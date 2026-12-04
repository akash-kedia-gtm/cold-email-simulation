create extension if not exists vector with schema extensions;

-- A single refresh can swap two ranks. Check the same composite key at the
-- end of that statement so the underlying groups and their vectors survive.
alter table public."grouped-sql"
  drop constraint "grouped-sql_pkey",
  add primary key (campaign_id, group_number) deferrable initially immediate,
  add column embedding extensions.vector(768),
  add column embedding_input_hash text check (embedding_input_hash ~ '^[0-9a-f]{64}$'),
  add column embedding_model text,
  add column embedding_model_revision text,
  add column embedding_template_version text,
  add column embedding_status text not null default 'pending'
    check (embedding_status in ('pending','processing','ready','failed','skipped')),
  add column embedding_updated_at timestamptz not null default now(),
  add column embedding_error text,
  add column embedding_claim_id uuid,
  add check ((embedding_status = 'processing') = (embedding_claim_id is not null)),
  add check ((embedding_status in ('failed','skipped')) = (embedding_error is not null)),
  add check (embedding_status <> 'ready' or embedding is not null),
  add check (embedding_status not in ('failed','skipped') or embedding is null),
  add check (embedding is null or
    (embedding_input_hash is not null and embedding_model is not null and
     embedding_model_revision is not null and embedding_template_version is not null and
     abs(extensions.vector_norm(embedding) - 1) < 0.0001));

grant update on public."grouped-sql" to service_role;
create unique index grouped_sql_embedding_claim on public."grouped-sql"(embedding_claim_id)
  where embedding_claim_id is not null;
create index grouped_sql_embedding_queue on public."grouped-sql"(embedding_status, embedding_updated_at)
  where embedding_status in ('pending','processing');

create or replace function lead_store.refresh_campaign_groups(p_campaign uuid, p_owner uuid)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  merge into public."grouped-sql" g using (
    select ord, item->>'industry' as industry, item->>'department' as department,
           item->>'seniority' as seniority, item->>'country' as country,
           (item->>'rows')::bigint as lead_count
    from jsonb_array_elements(lead_store.group_campaign_audience(p_campaign,p_owner)->'groups')
      with ordinality as src(item,ord)
  ) s on g.campaign_id = p_campaign and
    array[g.industry,g.department,g.seniority,g.country] = array[s.industry,s.department,s.seniority,s.country]
  when matched and (g.group_number,g.lead_count) <> (s.ord,s.lead_count) then
    update set group_number=s.ord, lead_count=s.lead_count
  when not matched by target then
    insert (campaign_id,group_number,industry,department,seniority,country,lead_count)
    values (p_campaign,s.ord,s.industry,s.department,s.seniority,s.country,s.lead_count)
  when not matched by source and g.campaign_id=p_campaign then delete;
end $$;

-- Also invalidate a claim if a maintenance tool edits matching attributes in place.
create function lead_store.invalidate_group_embedding() returns trigger
language plpgsql set search_path = '' as $$
begin
  -- A previously valid vector is quarantined until Python rechecks its exact
  -- input hash. Only 'ready' rows may be consumed.
  new.embedding_status := 'pending';
  new.embedding_claim_id := null;
  if new.embedding is null then
    new.embedding_input_hash := null;
  end if;
  new.embedding_error := null;
  new.embedding_updated_at := clock_timestamp();
  return new;
end $$;
create trigger reset_changed_group_embedding before update of industry, department, seniority, country
on public."grouped-sql" for each row
when ((old.industry,old.department,old.seniority,old.country) is distinct from
      (new.industry,new.department,new.seniority,new.country))
execute function lead_store.invalidate_group_embedding();

-- The database and Python agree on one active configuration. A worker from an
-- older deployment cannot take a claim and overwrite a newer model's output.
create function public.claim_group_embeddings(p_campaign uuid, p_limit integer, p_model text,
  p_revision text, p_template text, p_reconcile boolean default false)
returns table(campaign_id uuid, group_number bigint, industry text, department text,
              seniority text, country text, claim_id uuid, reusable_hash text)
language plpgsql volatile set search_path = '' as $$
begin
  if (p_model,p_revision,p_template) is distinct from
     ('thenlper/gte-base','c078288308d8dee004ab72c6191778064285ec0c','group-v1') then
    raise sqlstate 'PT409' using message='Worker embedding configuration differs from the database.';
  end if;
  if p_limit is null or p_limit not between 1 and 128 then
    raise sqlstate 'PT400' using message='Invalid embedding batch size.';
  end if;
  return query
    with picked as (
      select g.campaign_id,g.group_number,
        g.embedding is not null and (g.embedding_model,g.embedding_model_revision,g.embedding_template_version)
          is not distinct from (p_model,p_revision,p_template) as reuse_config
      from public."grouped-sql" g
      where (p_campaign is null or g.campaign_id=p_campaign) and
        (g.embedding_status='pending' or
         (g.embedding_status='processing' and g.embedding_updated_at < now()-interval '10 minutes') or
         (p_reconcile and (g.embedding_model,g.embedding_model_revision,g.embedding_template_version)
              is distinct from (p_model,p_revision,p_template)))
      order by g.embedding_updated_at,g.campaign_id,g.group_number limit p_limit for update skip locked
    )
    update public."grouped-sql" g set embedding_claim_id=gen_random_uuid(), embedding_status='processing',
      embedding=case when p.reuse_config then g.embedding end, embedding_error=null,
      embedding_input_hash=case when p.reuse_config then g.embedding_input_hash end, embedding_updated_at=clock_timestamp(),
      embedding_model=p_model,embedding_model_revision=p_revision,embedding_template_version=p_template
    from picked p where (g.campaign_id,g.group_number)=(p.campaign_id,p.group_number)
    returning g.campaign_id,g.group_number,g.industry,g.department,g.seniority,g.country,g.embedding_claim_id,g.embedding_input_hash;
end $$;

create function public.finish_group_embeddings(p_results jsonb) returns integer
language plpgsql volatile set search_path = '' as $$
declare n integer;
begin
  -- The random claim identifies the actual group even if its rank changed.
  -- Expiration/reclaim, deletion and attribute edits all invalidate stale writes.
  update public."grouped-sql" g set embedding_status=r.status,embedding_error=r.error,
    embedding_input_hash=r.hash,embedding_claim_id=null,embedding_updated_at=clock_timestamp(),
    embedding=case when r.reuse and r.status='ready' and r.hash=g.embedding_input_hash then g.embedding
                   else r.embedding::text::extensions.vector(768) end
  from jsonb_to_recordset(p_results) as r(campaign_id uuid, claim_id uuid, status text,
                                          hash text, error text, embedding jsonb, reuse boolean)
  where g.campaign_id=r.campaign_id and g.embedding_claim_id=r.claim_id and g.embedding_status='processing'
    and r.status in ('ready','skipped','failed');
  get diagnostics n = row_count;
  return n;
end $$;

create function public.campaign_embedding_status(p_campaign uuid, p_owner uuid, p_retry boolean default false)
returns jsonb language plpgsql volatile set search_path = '' as $$
begin
  if not exists (select from public.campaigns where campaign_id=p_campaign and user_id=p_owner) then
    raise sqlstate 'PT404' using message='Campaign not found.';
  end if;
  if p_retry then
    update public."grouped-sql" set embedding_status='pending',embedding_error=null,embedding_updated_at=now()
    where campaign_id=p_campaign and embedding_status='failed';
  end if;
  return (select jsonb_build_object('campaign_id',p_campaign,
    'pending',count(*) filter (where embedding_status='pending'),
    'processing',count(*) filter (where embedding_status='processing'),
    'ready',count(*) filter (where embedding_status='ready'),
    'failed',count(*) filter (where embedding_status='failed'),
    'skipped',count(*) filter (where embedding_status='skipped'),
    'issues',coalesce(jsonb_agg(jsonb_build_object('group_number',group_number,'status',embedding_status,
      'error',embedding_error) order by group_number) filter (where embedding_error is not null),'[]'::jsonb))
    from public."grouped-sql" where campaign_id=p_campaign);
end $$;

revoke all on function lead_store.invalidate_group_embedding(), public.claim_group_embeddings(uuid,integer,text,text,text,boolean),
  public.finish_group_embeddings(jsonb), public.campaign_embedding_status(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.claim_group_embeddings(uuid,integer,text,text,text,boolean),
  public.finish_group_embeddings(jsonb), public.campaign_embedding_status(uuid,uuid,boolean) to service_role;
