create function public.group_persona_candidates(
  p_campaign uuid, p_owner uuid, p_group_number bigint, p_expected_hash text default null
) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  g public."grouped-sql"%rowtype;
  candidates jsonb;
begin
  if not exists (select from public.campaigns where campaign_id=p_campaign and user_id=p_owner) then
    raise sqlstate 'PT404' using message='Campaign not found.';
  end if;
  select * into g from public."grouped-sql" where campaign_id=p_campaign and group_number=p_group_number;
  if not found then raise sqlstate 'PT404' using message='Lead group not found.'; end if;
  if g.embedding_status in ('failed','skipped') then
    raise sqlstate 'PT422' using message='Group embedding ' || g.embedding_status || ': ' || g.embedding_error;
  end if;
  if g.embedding_status <> 'ready' then
    raise sqlstate 'PT409' using message='The group embedding is still being prepared.';
  end if;
  if p_expected_hash is not null and p_expected_hash is distinct from g.embedding_input_hash then
    raise sqlstate 'PT409' using message='The lead group changed. Load its candidates again.';
  end if;

  -- Compare the entire compatible, ready corpus. Persona UUID breaks cosine-distance ties.
  select coalesce(jsonb_agg(jsonb_build_object('persona_id', n.persona_id,
      'similarity', 1 - n.distance, 'description', n.description) order by n.distance,n.persona_id),'[]'::jsonb)
    into candidates from (
      select p.persona_id,p.description,p.embedding operator(extensions.<=>) g.embedding as distance
      from public."synthetic-personas-vector" p
      where p.embedding_status='ready' and p.embedding_model=g.embedding_model
        and p.embedding_model_revision=g.embedding_model_revision
      order by distance,p.persona_id limit 100
    ) n;

  return jsonb_build_object('group',jsonb_build_object('group_number',g.group_number,'industry',g.industry,
     'department',g.department,'seniority',g.seniority,'country',g.country,'lead_count',g.lead_count),
     'input_hash',g.embedding_input_hash,'candidates',candidates);
end $$;
revoke all on function public.group_persona_candidates(uuid,uuid,bigint,text) from public,anon,authenticated;
grant execute on function public.group_persona_candidates(uuid,uuid,bigint,text) to service_role;
