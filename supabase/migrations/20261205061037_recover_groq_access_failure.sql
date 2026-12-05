alter table lead_store.email_pilots add column retry_of uuid unique
  references lead_store.email_pilots(simulation_id);

create function lead_store.pilot_access_error(p_simulation uuid) returns text
language sql stable security invoker set search_path='' as $$
  select case when bool_and(status='failed' and coalesce(
    error ~ '^Groq returned HTTP (401|403)\.' or error='Not run after the first interview failed.', false))
    then min(error) filter(where dispatched_at is not null and error ~ '^Groq returned HTTP (401|403)\.') end
  from public.simulation_responses where simulation_id=p_simulation;
$$;

create function public.retry_pilot_access(p_campaign uuid,p_owner uuid,p_previous uuid)
returns uuid language plpgsql security invoker set search_path='' as $$
declare active_run uuid; fresh uuid:=gen_random_uuid();
begin
  if not exists(select from public.campaigns where campaign_id=p_campaign and user_id=p_owner) then
    raise sqlstate 'PT404' using message='Campaign not found.'; end if;
  select simulation_id into active_run from lead_store.campaign_preparations
    where campaign_id=p_campaign and state='ready' for update;
  if active_run is distinct from p_previous then
    if exists(select from lead_store.email_pilots where campaign_id=p_campaign and simulation_id=active_run and retry_of=p_previous)
      then return active_run; end if;
    raise sqlstate 'PT409' using message='The campaign has changed. Reopen the Simulate tab.';
  end if;
  if lead_store.pilot_access_error(active_run) is null then
    raise sqlstate 'PT409' using message='This pilot has no access failure to retry.'; end if;

  insert into lead_store.simulation_runs(simulation_id,campaign_id,shortlist_hash,group_results)
    select fresh,campaign_id,shortlist_hash,coalesce((select jsonb_object_agg(key,
      jsonb_set(value,'{simulation_id}',to_jsonb(fresh))) from jsonb_each(group_results)),'{}'::jsonb)
    from lead_store.simulation_runs where simulation_id=active_run;
  insert into public.simulations(simulation_id,campaign_id,persona_id,lead_group_numbers,persona_snapshot,selected_at)
    select fresh,campaign_id,persona_id,lead_group_numbers,persona_snapshot,selected_at
    from public.simulations where simulation_id=active_run;
  insert into lead_store.email_pilots(simulation_id,campaign_id,step_id,variant_id,subject_line,email_body,draft_hash,retry_of)
    select fresh,campaign_id,step_id,variant_id,subject_line,email_body,draft_hash,active_run
    from lead_store.email_pilots where simulation_id=active_run;
  insert into public.simulation_responses(simulation_id,campaign_id,persona_id,slot,step_id,variant_id,draft_hash,available_at)
    select fresh,campaign_id,persona_id,slot,step_id,variant_id,draft_hash,
      case when slot=1 then now() else 'infinity'::timestamptz end
    from public.simulation_responses where simulation_id=active_run;
  update lead_store.campaign_preparations set simulation_id=fresh where campaign_id=p_campaign;
  return fresh;
end $$;

-- Remaining slots become claimable only after the first real interview succeeds.
-- Worker expiry also passes through this trigger if delivery was uncertain.
create function lead_store.finish_pilot_access_check() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  update public.simulation_responses set available_at=now(),
    status=case when new.status='failed' then 'failed' else 'queued' end,
    completed_at=case when new.status='failed' then now() end,
    error=case when new.status='failed' then 'Not run after the first interview failed.' end
    where simulation_id=new.simulation_id and slot>1 and status='queued' and available_at='infinity';
  return new;
end $$;
create trigger finish_pilot_access_check after update of status on public.simulation_responses for each row
  when(new.slot=1 and new.status in ('replied','no_reply','failed') and old.status is distinct from new.status)
  execute function lead_store.finish_pilot_access_check();

revoke all on function lead_store.pilot_access_error(uuid),lead_store.finish_pilot_access_check(),
  public.retry_pilot_access(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function lead_store.pilot_access_error(uuid),lead_store.finish_pilot_access_check(),
  public.retry_pilot_access(uuid,uuid,uuid) to service_role;

create or replace function public.email_pilot_report(p_campaign uuid,p_owner uuid)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare progress jsonb; responses jsonb; sim uuid; access_error text;
begin
  -- Verifies ownership and counts terminal slots for the current campaign simulation.
  progress := public.email_pilot_progress(p_campaign,p_owner);
  if progress->>'state' not in ('ready','failed') then return progress; end if;

  select jsonb_agg(jsonb_build_object(
    'slot',r.slot,
    'name',coalesce(nullif(btrim(s.persona_snapshot->>'full_name'),''),nullif(btrim(s.persona_snapshot->>'display_name'),'')),
    'description',nullif(btrim(v.description),''),
    'outcome',case when r.status='failed' and r.dispatched_at is null and r.error='Not run after the first interview failed.' then 'not_run'
      when r.status='replied' then coalesce(r.reply_intent,'unclassified') else r.status end,
    'reply',r.reply_text
  ) order by r.slot) into responses
  from lead_store.campaign_preparations j join public.simulation_responses r using(campaign_id,simulation_id)
  join public.simulations s using(campaign_id,simulation_id,persona_id)
  left join public."synthetic-personas-vector" v on v.persona_id=r.persona_id
  where j.campaign_id=p_campaign and j.state='ready';
  if progress->>'state'='failed' then
    select simulation_id into sim from lead_store.campaign_preparations where campaign_id=p_campaign and state='ready';
    access_error:=lead_store.pilot_access_error(sim);
    if access_error is not null then
      progress:=progress || jsonb_build_object('access_failure', jsonb_build_object('simulation_id',sim,'detail',access_error));
    end if;
  end if;
  return progress || jsonb_build_object('responses',responses);
end $$;
