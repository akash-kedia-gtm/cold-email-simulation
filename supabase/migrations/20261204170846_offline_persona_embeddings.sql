-- Offline preparation only. Each vector belongs to the existing persona UUID.
alter table public."synthetic-personas-vector"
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
  add check ((embedding_status='processing') = (embedding_claim_id is not null)),
  add check ((embedding_status='ready') = (embedding is not null)),
  add check ((embedding_status in ('failed','skipped')) = (embedding_error is not null)),
  add check (embedding_status <> 'ready' or (
    embedding_input_hash is not null and embedding_model is not null and
    embedding_model_revision is not null and embedding_template_version is not null and
    embedding_input_hash = encode(sha256(convert_to(btrim(coalesce(description,''),E' \t\r\n'),'UTF8')),'hex') and
    abs(extensions.vector_norm(embedding)-1) < 0.0001));

grant update (embedding,embedding_input_hash,embedding_model,embedding_model_revision,
  embedding_template_version,embedding_status,embedding_updated_at,embedding_error,embedding_claim_id)
on public."synthetic-personas-vector" to service_role;
create index persona_embedding_claim_idx on public."synthetic-personas-vector"(embedding_claim_id)
where embedding_claim_id is not null;

create function lead_store.invalidate_persona_embedding() returns trigger
language plpgsql set search_path='' as $$
begin
  new.embedding := null;
  new.embedding_status := 'pending';
  new.embedding_input_hash := null;
  new.embedding_model := null;
  new.embedding_model_revision := null;
  new.embedding_template_version := null;
  new.embedding_error := null;
  new.embedding_claim_id := null;
  new.embedding_updated_at := clock_timestamp();
  return new;
end $$;
create trigger invalidate_persona_embedding before update of description on public."synthetic-personas-vector"
for each row when (btrim(coalesce(old.description,''),E' \t\r\n') is distinct from
                   btrim(coalesce(new.description,''),E' \t\r\n'))
execute function lead_store.invalidate_persona_embedding();

create function public.claim_persona_embeddings(p_limit integer,p_claim uuid,p_model text,p_revision text,p_template text)
returns table(persona_id uuid,description text) language plpgsql volatile set search_path='' as $$
begin
  if (p_model,p_revision,p_template) is distinct from
    ('thenlper/gte-base','c078288308d8dee004ab72c6191778064285ec0c','persona-description-v1') then
    raise sqlstate 'PT409' using message='Persona worker configuration differs from the database.';
  end if;
  if p_claim is null or p_limit is null or p_limit not between 1 and 1000 then
    raise sqlstate 'PT400' using message='Invalid claim or page size.';
  end if;
  return query
    with picked as (
      select p.persona_id from public."synthetic-personas-vector" p
      where p.embedding_status='pending'
         or (p.embedding_status='processing' and p.embedding_updated_at <= now()-interval '10 minutes')
         or (p.embedding_model,p.embedding_model_revision,p.embedding_template_version)
              is distinct from (p_model,p_revision,p_template)
      order by p.description collate "C",p.persona_id limit p_limit for update skip locked
    ), claimed as (
      update public."synthetic-personas-vector" p set embedding_status='processing',
        embedding_claim_id=p_claim,embedding_updated_at=clock_timestamp(),embedding_input_hash=null,
        embedding=null,embedding_error=null,embedding_model=p_model,embedding_model_revision=p_revision,
        embedding_template_version=p_template
      from picked where p.persona_id=picked.persona_id returning p.persona_id,p.description
    )
    select c.persona_id,c.description from claimed c order by c.description collate "C",c.persona_id;
end $$;

create function public.finish_persona_embeddings(p_claim uuid,p_results jsonb) returns integer
language plpgsql volatile set search_path='' as $$
declare n integer;
begin
  update public."synthetic-personas-vector" p set embedding_status=r.status,embedding_claim_id=null,
    embedding_updated_at=clock_timestamp(),embedding_error=r.error,embedding_input_hash=r.hash,
    embedding=r.embedding::extensions.vector(768)
  from jsonb_to_recordset(p_results) as r(persona_id uuid,status text,error text,hash text,embedding text)
  where p.persona_id=r.persona_id and p.embedding_claim_id=p_claim and p.embedding_status='processing'
    and r.status in ('ready','failed','skipped')
    and r.hash=encode(sha256(convert_to(btrim(coalesce(p.description,''),E' \t\r\n'),'UTF8')),'hex');
  get diagnostics n = row_count;
  return n;
end $$;

create function public.retry_persona_embeddings(p_claim uuid default null) returns integer
language plpgsql volatile set search_path='' as $$
declare n integer;
begin
  update public."synthetic-personas-vector" set embedding_status='pending',embedding_error=null,
    embedding_claim_id=null,embedding_updated_at=clock_timestamp()
  where (p_claim is null and embedding_status='failed')
     or (p_claim is not null and embedding_status='processing' and embedding_claim_id=p_claim);
  get diagnostics n = row_count;
  return n;
end $$;

create function public.persona_embedding_counts() returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object('total',count(*),'pending',count(*) filter(where embedding_status='pending'),
    'processing',count(*) filter(where embedding_status='processing'),'ready',count(*) filter(where embedding_status='ready'),
    'skipped',count(*) filter(where embedding_status='skipped'),'failed',count(*) filter(where embedding_status='failed'))
  from public."synthetic-personas-vector";
$$;

revoke all on function lead_store.invalidate_persona_embedding(),
  public.claim_persona_embeddings(integer,uuid,text,text,text),public.finish_persona_embeddings(uuid,jsonb),
  public.retry_persona_embeddings(uuid),public.persona_embedding_counts() from public,anon,authenticated;
grant execute on function public.claim_persona_embeddings(integer,uuid,text,text,text),
  public.finish_persona_embeddings(uuid,jsonb),public.retry_persona_embeddings(uuid),public.persona_embedding_counts()
to service_role;
