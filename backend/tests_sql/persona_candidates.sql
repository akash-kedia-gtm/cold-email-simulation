-- Two different directions, unequal group sizes and a tied group. Rank each UUID once.
begin;
create temporary table candidate_fixture as
  select gen_random_uuid() campaign,gen_random_uuid() owner_id,gen_random_uuid()::text model;
grant select on candidate_fixture to service_role;
insert into public.campaigns(campaign_id,user_id,type,tags,daily_limit)
  select campaign,owner_id,'Email Sequence','{}',25 from candidate_fixture;
insert into public."grouped-sql"(campaign_id,group_number,lead_count,industry,embedding,
    embedding_status,embedding_model,embedding_model_revision,embedding_template_version,embedding_input_hash)
  select campaign,i,case when i=1 then 100 else 1 end,'Software',
    ((case when i=1 then array[1::real,0] else array[0::real,1] end) ||array_fill(0::real,array[766]))::extensions.vector,
    'ready',model,'fixture','group-v1',repeat('a',64) from candidate_fixture cross join generate_series(1,3) i;
insert into public."synthetic-personas-vector"(persona_id,database_plan_id,industry,department,seniority,current_title,
    description,embedding,embedding_status,embedding_model,embedding_model_revision,embedding_template_version,embedding_input_hash)
  select gen_random_uuid(),gen_random_uuid(),'Software','Sales','VP','VP Sales',d,
    (case when i<=98 or i=104 then array[0::real,1] when i=99 then array[1::real,0]
          when i=100 then array[0.6::real,0.8] else array[0.6::real,-0.8] end ||
      array_fill(0::real,array[766]))::extensions.vector,'ready',model,case when i=104 then 'other' else 'fixture' end,
    'persona-description-v1',encode(sha256(convert_to(d,'UTF8')),'hex')
  from candidate_fixture cross join generate_series(1,104) i cross join lateral
    (select case when i<=98 then 'Shared description' else 'Fixture persona '||i end d) description;
set local role service_role;
do $$
declare t record; reply jsonb; hits jsonb;
begin
  select * into t from pg_temp.candidate_fixture;
  reply:=public.campaign_persona_candidates(t.campaign,t.owner_id);
  hits:=reply->'candidates';
  if jsonb_array_length(hits)<>100 or (select count(distinct v->>'persona_id') from jsonb_array_elements(hits) v)<>100
    or reply ? 'groups' or exists(select from jsonb_array_elements(reply->'matched_groups') g where g->>'group_number'='3')
    or exists(select from jsonb_array_elements(hits) v where not (v ?& array['current_title','industry','department','seniority','country','description']))
    or (reply->>'group_count')::int<>3 or jsonb_array_length(reply->'matched_groups')<>2
    or (select count(*) from jsonb_array_elements(hits) v where v->>'best_group_number'='1')<>1
    or (select count(*) from jsonb_array_elements(hits) v where v->>'best_group_number'='2')<>99
    or exists(select from jsonb_array_elements(hits) v where v?'embedding' or v->>'description'='Fixture persona 104')
    or (hits->98->>'similarity')::float8<>1 or abs((hits->99->>'similarity')::float8-0.8)>1e-6
    or hits->99->>'description'<>'Fixture persona 100' then raise exception 'Wrong global shortlist'; end if;
  if exists(select from (select item,lag(item) over(order by ord) prev from jsonb_array_elements(hits)
    with ordinality x(item,ord)) a where item->>'similarity'=prev->>'similarity'
    and item->>'persona_id'<=prev->>'persona_id') then raise exception 'Unstable ordering'; end if;
  if public.campaign_persona_candidates(t.campaign,t.owner_id,reply->>'shortlist_hash')<>reply then
    raise exception 'Preview and handoff differ'; end if;
  begin perform public.campaign_persona_candidates(t.campaign,gen_random_uuid());
    raise exception 'Wrong owner accepted'; exception when sqlstate 'PT404' then null; end;
  begin perform public.campaign_persona_candidates(t.campaign,t.owner_id,repeat('b',64));
    raise exception 'Stale preview accepted'; exception when sqlstate 'PT409' then null; end;
end $$;
insert into public."grouped-sql"(campaign_id,group_number,lead_count) select campaign,4,1 from pg_temp.candidate_fixture;
do $$ begin
  perform public.campaign_persona_candidates(campaign,owner_id) from pg_temp.candidate_fixture;
  raise exception 'Incomplete campaign accepted'; exception when sqlstate 'PT409' then null;
end $$;
rollback;
