-- A self-contained upload, edit, worker handoff and replay. No fixture data survives.
begin;
set local role service_role;
do $$
declare
  c uuid:=gen_random_uuid(); o uuid:=gen_random_uuid(); upload uuid:=gen_random_uuid();
  sim uuid:=gen_random_uuid(); pid uuid; h text:=repeat('a',64); j jsonb; status jsonb; fixture_work jsonb; token uuid;
begin
  insert into public.campaigns(campaign_id,user_id,type,tags,daily_limit) values(c,o,'Email Sequence','{}',25);
  if public.campaign_preparation_status(c,o,true)->>'state'<>'no_leads' then raise exception 'Empty campaign'; end if;
  perform public.upload_campaign_leads(c,o,upload,'fixture','["Industry","Department","Seniority","Country"]',
    '[["SaaS","Sales","VP","India"]]');
  status:=public.campaign_preparation_status(c,o,true);
  if status is distinct from '{"stage":"persona_embeddings","state":"queued","notice":null}'::jsonb then
    raise exception 'Upload did not schedule exactly one public progress state: %',status; end if;
  update lead_store.campaign_preparations set available_at='-infinity' where campaign_id=c;
  j:=public.claim_campaign_preparation(); token:=(j->>'claim_id')::uuid;
  if (j->>'campaign_id')::uuid<>c or token is null then raise exception 'Wrong claim'; end if;
  perform public.upload_campaign_leads(c,o,upload,'fixture','["Industry","Department","Seniority","Country"]',
    '[["SaaS","Sales","VP","India"]]');
  if (select claim_id from lead_store.campaign_preparations where campaign_id=c) is distinct from token then
    raise exception 'Duplicate upload reset the job'; end if;
  perform public.upload_campaign_leads(c,o,gen_random_uuid(),'fixture2','["Industry","Department","Seniority","Country"]',
    '[["SaaS","Sales","VP","India"]]');
  if public.advance_campaign_preparation(c,token,'saving','queued') then raise exception 'Accepted stale claim'; end if;
  update lead_store.campaign_preparations set available_at='-infinity' where campaign_id=c;
  j:=public.claim_campaign_preparation(); token:=(j->>'claim_id')::uuid;
  if not public.advance_campaign_preparation(c,token,'confirming','waiting','quota',60,0) then raise exception 'Retry scheduling'; end if;
  if (select available_at<=clock_timestamp() or claim_id is not null from lead_store.campaign_preparations where campaign_id=c)
    then raise exception 'Waiting claim was not released'; end if;
  begin perform public.campaign_preparation_status(c,gen_random_uuid(),true);
    raise exception 'Wrong owner accepted'; exception when sqlstate 'PT404' then null; end;
  select persona_id into strict pid from public.synthetic_personas order by persona_id limit 1;
  fixture_work:=jsonb_build_object('shortlist',jsonb_build_object('matched_groups','[{"group_number":1}]'::jsonb,
    'candidates','[{}]'::jsonb,'shortlist_hash',h),'simulation_id',sim,'decisions',jsonb_build_object('1',
    jsonb_build_object('selected_persona_ids',jsonb_build_array(pid),'model','fixture','request_id','fixture')));
  update lead_store.campaign_preparations set stage='saving',work=fixture_work,available_at='-infinity' where campaign_id=c;
  j:=public.claim_campaign_preparation(); token:=(j->>'claim_id')::uuid;
  if public.finish_campaign_preparation(c,o,gen_random_uuid()) then raise exception 'Stale save'; end if;
  if not public.finish_campaign_preparation(c,o,token) then raise exception 'Missing final save'; end if;
  if public.finish_campaign_preparation(c,o,token) then raise exception 'Repeated claim'; end if;
  status:=public.campaign_preparation_status(c,o,true);
  if status is distinct from '{"stage":"saving","state":"ready","notice":null}'::jsonb or
    not exists(select from public.simulations where campaign_id=c and simulation_id=sim and persona_id=pid) or
    public.preparation_saved_run(c,o,h)->>'simulation_id'<>sim::text then raise exception 'Saved state or resume'; end if;
end $$;
rollback;
