create or replace function public.campaign_persona_candidates(
  p_campaign uuid, p_owner uuid, p_expected_hash text default null
) returns jsonb language plpgsql stable security invoker set search_path='' set statement_timeout='45s' as $$
declare
  n_ready integer;
  n_skipped integer;
  n_pending integer;
  n_failed integer;
  result jsonb;
  fingerprint text;
begin
  if not exists (select from public.campaigns where campaign_id=p_campaign and user_id=p_owner) then
    raise sqlstate 'PT404' using message='Campaign not found.';
  end if;
  select count(*) filter (where embedding_status='ready'), count(*) filter (where embedding_status='skipped'),
         count(*) filter (where embedding_status in ('pending','processing')), count(*) filter (where embedding_status='failed')
    into n_ready,n_skipped,n_pending,n_failed from public."grouped-sql" where campaign_id=p_campaign;
  if n_failed>0 then raise sqlstate 'PT422' using message='Retry failed lead group embeddings before ranking this campaign.'; end if;
  if n_pending>0 then raise sqlstate 'PT409' using message='Campaign lead group embeddings are still being prepared.'; end if;
  if n_ready=0 then raise sqlstate 'PT422' using message='This campaign has no lead groups with usable embeddings.'; end if;

  with groups as materialized (
    -- Copy the vector values into memory once so comparisons avoid repeated TOAST reads.
    select group_number,industry,department,seniority,country,lead_count,
           embedding::real[]::extensions.vector as vec,embedding_model,embedding_model_revision
    from public."grouped-sql" where campaign_id=p_campaign and embedding_status='ready'
  ), winners as materialized (
    select p.persona_id,nearest.distance,nearest.group_number
    from public."synthetic-personas-vector" p
    cross join lateral (select p.embedding::real[]::extensions.vector as vec offset 0) loaded
    cross join lateral (
      select g.group_number, g.vec operator(extensions.<=>) loaded.vec as distance
      from groups g where (g.embedding_model,g.embedding_model_revision)=(p.embedding_model,p.embedding_model_revision)
      order by distance,g.group_number limit 1
    ) nearest
    where p.embedding_status='ready' and exists (select from groups g where
      (g.embedding_model,g.embedding_model_revision)=(p.embedding_model,p.embedding_model_revision))
    order by nearest.distance,p.persona_id limit 100
  )
  select jsonb_build_object('group_count',n_ready,'skipped_group_count',n_skipped,
    'groups',(select jsonb_agg(jsonb_build_object('group_number',g.group_number,
       'industry',g.industry,'department',g.department,'seniority',g.seniority,'country',g.country)
       order by g.group_number) from groups g),
    'matched_groups',coalesce((select jsonb_agg(jsonb_build_object('group_number',g.group_number,
       'industry',g.industry,'department',g.department,'seniority',g.seniority,'country',g.country,'lead_count',g.lead_count)
       order by g.group_number) from groups g where exists(select from winners w where w.group_number=g.group_number)),'[]'::jsonb),
    'candidates',coalesce((select jsonb_agg(jsonb_build_object('persona_id',w.persona_id,'similarity',1-w.distance,
       'best_group_number',w.group_number,'description',p.description,'current_title',p.current_title,
       'industry',p.industry,'department',p.department,'seniority',p.seniority,'country',p.country) order by w.distance,w.persona_id)
       from winners w join public."synthetic-personas-vector" p on p.persona_id=w.persona_id),'[]'::jsonb))
    into result;
  fingerprint:=encode(sha256(convert_to(result::text,'UTF8')),'hex');
  if p_expected_hash is not null and p_expected_hash is distinct from fingerprint then
    raise sqlstate 'PT409' using message='The campaign shortlist changed. Refresh the preview before sending.';
  end if;
  return result || jsonb_build_object('shortlist_hash',fingerprint);
end $$;
