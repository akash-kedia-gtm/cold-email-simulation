-- Transaction-only fixtures check cosine ordering independently of the real persona collection.
begin;
create temporary table candidate_fixture as
  select gen_random_uuid() campaign,gen_random_uuid() owner_id,gen_random_uuid()::text model;
grant select on candidate_fixture to service_role;
insert into public.campaigns(campaign_id,user_id,type,tags,daily_limit)
  select campaign,owner_id,'Email Sequence','{}',25 from candidate_fixture;
insert into public."grouped-sql"(campaign_id,group_number,lead_count,industry,embedding,
    embedding_status,embedding_model,embedding_model_revision,embedding_template_version,embedding_input_hash)
  select campaign,1,3,'Software',(array[1::real]||array_fill(0::real,array[767]))::extensions.vector,
    'ready',model,'fixture','group-v1',repeat('a',64) from candidate_fixture;
insert into public."grouped-sql"(campaign_id,group_number,lead_count)
  select campaign,2,1 from candidate_fixture;
insert into public."synthetic-personas-vector"(persona_id,database_plan_id,industry,department,seniority,current_title,
    description,embedding,embedding_status,embedding_model,embedding_model_revision,embedding_template_version,embedding_input_hash)
  select gen_random_uuid(),gen_random_uuid(),'Software','Sales','VP','VP Sales',d,
    (case when i<=99 or i>103 then array[1::real,0] else array[0::real,1] end ||
      array_fill(0::real,array[766]))::extensions.vector,'ready',model,case when i>103 then 'other' else 'fixture' end,
    'persona-description-v1',encode(sha256(convert_to(d,'UTF8')),'hex')
  from candidate_fixture cross join generate_series(1,104) i cross join lateral (select 'Fixture persona ' || i as d) description;
set local role service_role;
do $$
declare t record; reply jsonb; hits jsonb;
begin
  select * into t from pg_temp.candidate_fixture;
  reply:=public.group_persona_candidates(t.campaign,t.owner_id,1,repeat('a',64));
  hits:=reply->'candidates';
  if jsonb_array_length(hits)<>100 or (hits->98->>'similarity')::numeric<>1
     or (hits->99->>'similarity')::numeric<>0 or exists (
    select from (select item,lag(item) over(order by ord) prev from jsonb_array_elements(hits) with ordinality x(item,ord)) a
    where item?'embedding' or item->>'description'='Fixture persona 104'
       or (item->>'similarity'=prev->>'similarity' and item->>'persona_id'<=prev->>'persona_id')
  ) then raise exception 'Unexpected candidate ordering, filtering or fields'; end if;
  begin
    perform public.group_persona_candidates(t.campaign,gen_random_uuid(),1);
    raise exception 'Accepted wrong owner';
  exception when sqlstate 'PT404' then null; end;
  begin
    perform public.group_persona_candidates(t.campaign,t.owner_id,2);
    raise exception 'Accepted pending group';
  exception when sqlstate 'PT409' then null; end;
  begin
    perform public.group_persona_candidates(t.campaign,t.owner_id,1,repeat('b',64));
    raise exception 'Accepted stale group hash';
  exception when sqlstate 'PT409' then null; end;
end $$;
rollback;
