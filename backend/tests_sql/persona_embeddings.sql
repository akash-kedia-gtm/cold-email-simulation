-- Transaction-only fixture. All source personas and their descriptions are untouched.
begin;
create temporary table persona_gte_fixture as select gen_random_uuid() as id;
insert into public."synthetic-personas-vector" (persona_id,database_plan_id,industry,department,seniority,current_title,description)
select id,gen_random_uuid(),'Fixture','Fixture','Fixture','Fixture','! offline preparation regression fixture' from persona_gte_fixture;
grant select on persona_gte_fixture to service_role;

set local role service_role;
do $$
declare
  id uuid := (select f.id from pg_temp.persona_gte_fixture f);
  lease uuid := gen_random_uuid();
  other_lease uuid := gen_random_uuid();
  model text := 'thenlper/gte-base';
  rev text := 'c078288308d8dee004ab72c6191778064285ec0c';
  ver text := 'persona-description-v1';
  d text := '! offline preparation regression fixture';
  h text := encode(sha256(convert_to(d,'UTF8')),'hex');
  payload jsonb := jsonb_build_array(jsonb_build_object('persona_id',id,'status','ready',
    'hash',h,'embedding',to_jsonb(array[1.]||array_fill(0.,array[767]))));
begin
  if (select persona_id from public.claim_persona_embeddings(1,lease,model,rev,ver)) is distinct from id then
    raise exception 'Fixture claim failed'; end if;
  if public.finish_persona_embeddings(other_lease,payload)<>0 then raise exception 'Wrong lease accepted'; end if;
  update public."synthetic-personas-vector" set embedding_updated_at=now()-interval '11 minutes' where persona_id=id;
  if (select persona_id from public.claim_persona_embeddings(1,other_lease,model,rev,ver)) is distinct from id then
    raise exception 'Expired lease not reclaimed'; end if;
  if public.finish_persona_embeddings(lease,payload)<>0 then raise exception 'Superseded lease accepted'; end if;
  if public.finish_persona_embeddings(other_lease,jsonb_build_array(jsonb_build_object(
      'persona_id',id,'status','failed','hash',h,'error','Fixture failure')))<>1 then raise exception 'Failure not saved'; end if;
  perform public.retry_persona_embeddings();
  if (select persona_id from public.claim_persona_embeddings(1,lease,model,rev,ver)) is distinct from id then
    raise exception 'Failed fixture not retried'; end if;
  if public.finish_persona_embeddings(lease,payload)<>1 then raise exception 'Valid vector rejected'; end if;
  update public."synthetic-personas-vector" set embedding_template_version='older' where persona_id=id;
  if (select persona_id from public.claim_persona_embeddings(1,other_lease,model,rev,ver)) is distinct from id then
    raise exception 'Old configuration not reclaimed'; end if;
  if public.finish_persona_embeddings(other_lease,payload)<>1 then raise exception 'Reconfigured save failed'; end if;
end $$;

reset role;
do $$
declare
  id uuid := (select f.id from pg_temp.persona_gte_fixture f);
  lease uuid := gen_random_uuid();
  payload jsonb := jsonb_build_array(jsonb_build_object('persona_id',id,'status','ready',
    'hash',repeat('d',64),'embedding',to_jsonb(array[1.]||array_fill(0.,array[767]))));
begin
  update public."synthetic-personas-vector" set description='  ! offline preparation regression fixture  ' where persona_id=id;
  if (select embedding_status from public."synthetic-personas-vector" where persona_id=id)<>'ready' then
    raise exception 'Whitespace-only change invalidated a valid embedding'; end if;
  update public."synthetic-personas-vector" set description='! changed fixture' where persona_id=id;
  if (select embedding_status from public."synthetic-personas-vector" where persona_id=id)<>'pending' then
    raise exception 'Description edit did not invalidate embedding'; end if;
  if (select persona_id from public.claim_persona_embeddings(1,lease,'thenlper/gte-base',
    'c078288308d8dee004ab72c6191778064285ec0c','persona-description-v1')) is distinct from id then
    raise exception 'Edited row not claimed'; end if;
  if public.finish_persona_embeddings(lease,payload)<>0 then raise exception 'Stale hash accepted'; end if;
  update public."synthetic-personas-vector" set description='! edited again during inference' where persona_id=id;
  if public.finish_persona_embeddings(lease,payload)<>0 then raise exception 'Stale claim accepted after edit'; end if;
end $$;
rollback;
