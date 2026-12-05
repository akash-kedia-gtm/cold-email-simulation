-- Exercise both input arrival orders and a 100-person audience. Roll back all fixture rows.
begin;
set local role service_role;
do $$
declare c uuid:=gen_random_uuid(); o uuid:=gen_random_uuid(); sim uuid:=gen_random_uuid(); ids uuid[];
  c2 uuid:=gen_random_uuid(); sim2 uuid:=gen_random_uuid(); h text:=repeat('a',64); j jsonb; claim uuid;
  p uuid; dispatched int:=0; old_ids uuid[]; report jsonb; row_result jsonb;
begin
  insert into public.campaigns(campaign_id,user_id,type,tags,daily_limit) values
    (c,o,'Email Sequence','{}',25),(c2,o,'Email Sequence','{}',25);
  select array_agg(persona_id order by persona_id) into ids from
    (select persona_id from public.synthetic_personas order by persona_id limit 100) a;
  if cardinality(ids)<>100 then raise exception 'Test needs 100 source fixtures'; end if;
  perform public.set_pilot_target(c,o,'first','a');
  perform public.save_email_draft(c,o,'first','a','Original subject','Hi {{firstName}}');
  if exists(select from lead_store.email_pilots where campaign_id=c) then raise exception 'Started early'; end if;
  perform public.save_simulation_group(c,o,sim,h,10,ids,100,'fixture',null);
  insert into lead_store.campaign_preparations(campaign_id,simulation_id) values(c,sim);
  update lead_store.campaign_preparations set state='ready' where campaign_id=c;
  select array_agg(persona_id order by slot) into old_ids from public.simulation_responses where simulation_id=sim;
  if cardinality(old_ids) is distinct from 5 or not old_ids <@ ids then raise exception 'Incorrect pilot sample'; end if;
  if public.email_pilot_report(c,o) ? 'responses' then raise exception 'Released pending interviews'; end if;
  perform public.save_email_draft(c,o,'first','a','Edited subject','Edited body');
  perform public.set_pilot_target(c,o,'first','b');
  perform public.save_email_draft(c,o,'first','b','Another variant','Another body');
  if (select subject_line from lead_store.email_pilots where simulation_id=sim)<>'Original subject' or
    (select array_agg(persona_id order by slot) from public.simulation_responses where simulation_id=sim) is distinct from old_ids
    then raise exception 'Changed an already frozen pilot'; end if;
  -- Make this transaction's own records take priority over any other pending work.
  update public.simulation_responses set available_at='-infinity' where simulation_id=sim;
  for i in 1..5 loop
    j:=public.claim_pilot_interview();
    if (j->>'simulation_id')::uuid is distinct from sim or j->>'subject'<>'Original subject'
      or j->'profile'->>'persona_id'<>j->>'persona_id' then raise exception 'Invalid claim'; end if;
    claim:=(j->>'claim_id')::uuid; p:=(j->>'persona_id')::uuid;
    if not public.dispatch_labelled_pilot_interview(sim,p,claim,'fixture','Rendered subject','Rendered body') or
      public.dispatch_pilot_interview(sim,p,claim,'fixture','Again','Again') then raise exception 'Duplicate send'; end if;
    dispatched:=dispatched+1;
    if public.finish_pilot_interview(sim,p,claim,'queued') then raise exception 'Dispatched slot requeued'; end if;
    if i=1 then
      update public.simulation_responses set available_at='-infinity' where simulation_id=sim and persona_id=p;
    elsif i=2 then
      perform public.save_pilot_reply(sim,p,claim,'Could you send details?','positive','test');
    elsif i=3 then
      perform public.save_pilot_reply(sim,p,claim,'Please remove me.','negative','test');
    elsif i=4 then
      -- V1 callers can still finish an in-flight free-text interview during rollout.
      perform public.finish_pilot_interview(sim,p,claim,'replied','An earlier reply.');
    else
      perform public.finish_pilot_interview(sim,p,claim,'no_reply');
    end if;
  end loop;
  report:=public.email_pilot_progress(c,o);
  if dispatched<>5 or report->>'state'<>'failed' or report->>'total'<>'5' or report->>'completed'<>'5'
    or (select count(*) from public.simulation_responses where simulation_id=sim and status='failed')<>1 or
    (select count(*) from public.simulation_responses where simulation_id=sim and status='no_reply')<>1 then
    raise exception 'Wrong outcomes or uncertain delivery retried: %',report; end if;

  report:=public.email_pilot_report(c,o);
  if report->>'state'<>'failed' or jsonb_array_length(report->'responses')<>5
    or report->'responses'->0->>'outcome' is distinct from 'failed'
    or report->'responses'->1->>'outcome' is distinct from 'positive'
    or report->'responses'->1->>'reply' is distinct from 'Could you send details?'
    or report->'responses'->2->>'outcome' is distinct from 'negative'
    or report->'responses'->3->>'outcome' is distinct from 'unclassified'
    or report->'responses'->4->>'outcome' is distinct from 'no_reply'
    or report->'responses'->4->>'reply' is not null then raise exception 'Incorrect report %',report; end if;
  for i in 1..5 loop
    row_result:=report->'responses'->(i-1);
    if (row_result->>'slot')::int<>i or row_result->>'name' is distinct from
        (select coalesce(persona_snapshot->>'full_name',persona_snapshot->>'display_name') from public.simulations where simulation_id=sim and persona_id=old_ids[i])
      or row_result->>'description' is distinct from (select trim(description) from public."synthetic-personas-vector" where persona_id=old_ids[i])
      or (row_result-array['slot','name','description','outcome','reply']::text[])<>'{}'::jsonb
      then raise exception 'Persona data mismatch or excess fields'; end if;
  end loop;
  if public.email_pilot_report(c,o) is distinct from report then raise exception 'Report changed on refresh'; end if;
  begin perform public.email_pilot_report(c,gen_random_uuid()); raise exception 'Wrong owner saw replies';
    exception when sqlstate 'PT404' then null; end;

  perform public.save_simulation_group(c2,o,sim2,h,7,ids[1:2],100,'fixture',null);
  insert into lead_store.campaign_preparations(campaign_id,simulation_id) values(c2,sim2);
  update lead_store.campaign_preparations set state='ready' where campaign_id=c2;
  perform public.save_email_draft(c2,o,'followup','a','Follow-up','Other');
  perform public.set_pilot_target(c2,o,'first','a');
  if public.email_pilot_progress(c2,o)->>'notice'<>'draft' then raise exception 'Used a follow-up'; end if;
  perform public.save_email_draft(c2,o,'first','a','Test','Body');
  if public.email_pilot_progress(c2,o)->>'total'<>'2' then raise exception 'Expected only two interviews'; end if;
  begin perform public.set_pilot_target(c2,gen_random_uuid(),'first','wrong');
    raise exception 'Accepted wrong owner'; exception when sqlstate 'PT404' then null; end;
end $$;
rollback;
