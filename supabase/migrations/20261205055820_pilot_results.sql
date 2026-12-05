-- Existing free-text replies keep their original text and an unknown intent.
alter table public.simulation_responses add column reply_intent text
  check (reply_intent is null or (status = 'replied' and reply_intent in ('positive','negative')));

-- Keep the original dispatch and completion transitions as the single claim checks.
create function public.dispatch_labelled_pilot_interview(p_simulation uuid,p_persona uuid,p_claim uuid,
  p_model text,p_subject text,p_body text)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
  if not public.dispatch_pilot_interview(p_simulation,p_persona,p_claim,p_model,p_subject,p_body) then
    return false;
  end if;
  update public.simulation_responses set prompt_version='cold-email-v2'
    where simulation_id=p_simulation and persona_id=p_persona;
  return true;
end $$;

create function public.save_pilot_reply(p_simulation uuid,p_persona uuid,p_claim uuid,p_reply text,
  p_reply_intent text,p_request_id text)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
  if p_reply_intent is null or p_reply_intent not in ('positive','negative') then
    raise sqlstate 'PT400' using message='Invalid reply intent.';
  end if;
  if not public.finish_pilot_interview(p_simulation,p_persona,p_claim,'replied',
    p_reply=>p_reply,p_request_id=>p_request_id) then return false; end if;
  update public.simulation_responses set reply_intent=p_reply_intent
    where simulation_id=p_simulation and persona_id=p_persona;
  return true;
end $$;

create function public.email_pilot_report(p_campaign uuid,p_owner uuid)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare progress jsonb; responses jsonb;
begin
  -- Verifies ownership and counts terminal slots for the current campaign simulation.
  progress := public.email_pilot_progress(p_campaign,p_owner);
  if progress->>'state' not in ('ready','failed') then return progress; end if;

  select jsonb_agg(jsonb_build_object(
    'slot',r.slot,
    'name',coalesce(nullif(btrim(s.persona_snapshot->>'full_name'),''),nullif(btrim(s.persona_snapshot->>'display_name'),'')),
    'description',nullif(btrim(v.description),''),
    'outcome',case when r.status='replied' then coalesce(r.reply_intent,'unclassified') else r.status end,
    'reply',r.reply_text
  ) order by r.slot) into responses
  from lead_store.campaign_preparations j join public.simulation_responses r using(campaign_id,simulation_id)
  join public.simulations s using(campaign_id,simulation_id,persona_id)
  left join public."synthetic-personas-vector" v on v.persona_id=r.persona_id
  where j.campaign_id=p_campaign and j.state='ready';
  return progress || jsonb_build_object('responses',responses);
end $$;

revoke all on function public.dispatch_labelled_pilot_interview(uuid,uuid,uuid,text,text,text),
  public.save_pilot_reply(uuid,uuid,uuid,text,text,text),
  public.email_pilot_report(uuid,uuid) from public,anon,authenticated;
grant execute on function public.dispatch_labelled_pilot_interview(uuid,uuid,uuid,text,text,text),
  public.save_pilot_reply(uuid,uuid,uuid,text,text,text),
  public.email_pilot_report(uuid,uuid) to service_role;
