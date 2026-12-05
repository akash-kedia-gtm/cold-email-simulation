-- One frozen first-email draft and at most five interview slots per prepared audience.
create table lead_store.pilot_targets (
  campaign_id uuid primary key references public.campaigns on delete cascade,
  step_id text not null, variant_id text not null
);
create table lead_store.email_pilots (
  simulation_id uuid primary key, campaign_id uuid not null,
  step_id text not null, variant_id text not null, subject_line text not null, email_body text not null,
  draft_hash text not null, created_at timestamptz not null default now(),
  foreign key (campaign_id,simulation_id) references lead_store.simulation_runs(campaign_id,simulation_id) on delete cascade
);
create table public.simulation_responses (
  simulation_id uuid not null references lead_store.email_pilots on delete cascade,
  campaign_id uuid not null, persona_id uuid not null,
  slot smallint not null check (slot between 1 and 5),
  step_id text not null, variant_id text not null, draft_hash text not null,
  prompt_version text not null default 'cold-email-v1', model text,
  status text not null default 'queued' check (status in ('queued','claimed','dispatched','replied','no_reply','failed')),
  reply_text text, rendered_subject text, rendered_body text, error text, request_id text,
  claim_id uuid, available_at timestamptz not null default now(), dispatched_at timestamptz, completed_at timestamptz,
  primary key (simulation_id,persona_id), unique (simulation_id,slot),
  foreign key (simulation_id,persona_id) references public.simulations(simulation_id,persona_id) on delete cascade,
  foreign key (campaign_id,simulation_id) references lead_store.simulation_runs(campaign_id,simulation_id) on delete cascade,
  check ((status='replied') = (reply_text is not null)),
  check (status not in ('dispatched','replied','no_reply') or dispatched_at is not null)
);
create index pilot_response_due on public.simulation_responses(available_at)
  where status in ('queued','claimed','dispatched');
alter table lead_store.pilot_targets enable row level security;
alter table lead_store.email_pilots enable row level security;
alter table public.simulation_responses enable row level security;
revoke all on lead_store.pilot_targets,lead_store.email_pilots,public.simulation_responses from public,anon,authenticated;
grant select,insert,update on lead_store.pilot_targets,lead_store.email_pilots,public.simulation_responses to service_role;

create function lead_store.schedule_email_pilot(p_campaign uuid)
returns void language plpgsql security invoker set search_path='' as $$
declare pilot lead_store.email_pilots%rowtype;
begin
  perform pg_advisory_xact_lock(hashtextextended('email-pilot:'||p_campaign::text,0));
  insert into lead_store.email_pilots(simulation_id,campaign_id,step_id,variant_id,subject_line,email_body,draft_hash)
    select j.simulation_id,j.campaign_id,d.step_id,d.variant_id,d.subject_line,d.email_body,
      encode(sha256(convert_to(jsonb_build_array(d.subject_line,d.email_body)::text,'UTF8')),'hex')
    from lead_store.campaign_preparations j join lead_store.pilot_targets t using(campaign_id)
    join public."email-sequence" d using(campaign_id,step_id,variant_id)
    where j.campaign_id=p_campaign and j.state='ready' and btrim(d.subject_line)<>'' and btrim(d.email_body)<>''
    on conflict(simulation_id) do nothing returning * into pilot;
  if not found then return; end if;
  insert into public.simulation_responses(campaign_id,simulation_id,persona_id,slot,step_id,variant_id,draft_hash)
    select pilot.campaign_id,pilot.simulation_id,s.persona_id,
      row_number() over (order by md5(s.simulation_id::text||s.persona_id::text),s.persona_id),
      pilot.step_id,pilot.variant_id,pilot.draft_hash from public.simulations s
    where s.campaign_id=pilot.campaign_id and s.simulation_id=pilot.simulation_id
    order by md5(s.simulation_id::text||s.persona_id::text),s.persona_id limit 5;
end $$;

create function lead_store.on_pilot_input() returns trigger language plpgsql security invoker set search_path='' as $$
begin
  perform lead_store.schedule_email_pilot(new.campaign_id);
  return new;
end $$;
create trigger pilot_audience_ready after update of state on lead_store.campaign_preparations
  for each row when(new.state='ready') execute function lead_store.on_pilot_input();
create function lead_store.on_pilot_draft_save() returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if exists(select from lead_store.pilot_targets where campaign_id=new.campaign_id
    and step_id=new.step_id and variant_id=new.variant_id) then
    perform lead_store.schedule_email_pilot(new.campaign_id);
  end if;
  return new;
end $$;
create trigger pilot_draft_saved after insert or update on public."email-sequence"
  for each row execute function lead_store.on_pilot_draft_save();

create function public.set_pilot_target(p_campaign uuid,p_owner uuid,p_step text,p_variant text)
returns void language plpgsql security invoker set search_path='' as $$
begin
  if not exists(select from public.campaigns where campaign_id=p_campaign and user_id=p_owner) then
    raise sqlstate 'PT404' using message='Campaign not found.'; end if;
  if p_step is null or p_variant is null or length(p_step) not between 1 and 128 or length(p_variant) not between 1 and 128 then
    raise sqlstate 'PT400' using message='Invalid email step or variant.'; end if;
  insert into lead_store.pilot_targets values(p_campaign,p_step,p_variant)
    on conflict(campaign_id) do update set step_id=excluded.step_id,variant_id=excluded.variant_id;
  perform lead_store.schedule_email_pilot(p_campaign);
end $$;

create function public.claim_pilot_interview() returns jsonb language plpgsql volatile security invoker set search_path='' as $$
declare r public.simulation_responses%rowtype;
begin
  -- A lost reply after dispatch is ambiguous. Never spend a second provider call on this slot.
  update public.simulation_responses set status='failed',error='The worker stopped after dispatch.',completed_at=now(),claim_id=null
    where status='dispatched' and available_at<=clock_timestamp();
  with picked as (
    select i.simulation_id,i.persona_id from public.simulation_responses i join lead_store.campaign_preparations j
      on (j.campaign_id,j.simulation_id)=(i.campaign_id,i.simulation_id) and j.state='ready'
    where i.status in ('queued','claimed') and i.dispatched_at is null and i.available_at<=clock_timestamp()
    order by i.available_at,i.slot limit 1 for update of i skip locked
  ) update public.simulation_responses i set status='claimed',claim_id=gen_random_uuid(),available_at=now()+interval '3 minutes'
    from picked p where (i.simulation_id,i.persona_id)=(p.simulation_id,p.persona_id) returning i.* into r;
  if not found then return null; end if;
  return (select jsonb_build_object('simulation_id',r.simulation_id,'persona_id',r.persona_id,'claim_id',r.claim_id,
    'subject',e.subject_line,'body',e.email_body,'profile',s.persona_snapshot)
    from lead_store.email_pilots e join public.simulations s using(simulation_id)
    where e.simulation_id=r.simulation_id and s.persona_id=r.persona_id);
end $$;

create function public.dispatch_pilot_interview(p_simulation uuid,p_persona uuid,p_claim uuid,p_model text,p_subject text,p_body text)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
  update public.simulation_responses i set status='dispatched',dispatched_at=now(),model=p_model,
    rendered_subject=p_subject,rendered_body=p_body,error=null,available_at=now()+interval '5 minutes'
    from lead_store.campaign_preparations j
    where i.simulation_id=p_simulation and i.persona_id=p_persona and i.claim_id=p_claim and i.status='claimed'
      and i.dispatched_at is null and (j.campaign_id,j.simulation_id)=(i.campaign_id,i.simulation_id) and j.state='ready';
  return found;
end $$;

create function public.finish_pilot_interview(p_simulation uuid,p_persona uuid,p_claim uuid,p_status text,
  p_reply text default null,p_error text default null,p_request_id text default null,p_delay integer default 0)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
  if p_status not in ('queued','replied','no_reply','failed') or
    (p_status='replied' and coalesce(btrim(p_reply),'')='') then raise sqlstate 'PT400' using message='Invalid outcome.'; end if;
  update public.simulation_responses set status=p_status,reply_text=p_reply,error=p_error,request_id=p_request_id,
    available_at=now()+make_interval(secs=>greatest(0,p_delay)),claim_id=null,
    completed_at=case when p_status<>'queued' then now() end
    where simulation_id=p_simulation and persona_id=p_persona and claim_id=p_claim
      and ((status='claimed' and p_status in ('queued','failed')) or
           (status='dispatched' and p_status in ('replied','no_reply','failed')));
  return found;
end $$;

create function public.email_pilot_progress(p_campaign uuid,p_owner uuid)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare sim uuid; n integer; done integer; failed integer; waiting text;
begin
  if not exists(select from public.campaigns where campaign_id=p_campaign and user_id=p_owner) then
    raise sqlstate 'PT404' using message='Campaign not found.'; end if;
  select simulation_id into sim from lead_store.campaign_preparations where campaign_id=p_campaign and state='ready';
  select count(*),count(*) filter(where status in ('no_reply','replied','failed')),
    count(*) filter(where status='failed'), min(error) filter(where status='queued' and available_at>now())
    into n,done,failed,waiting from public.simulation_responses where simulation_id=sim;
  return jsonb_build_object('stage','simulating','state',case when n=0 then 'waiting' when done=n and failed>0 then 'failed'
    when done=n then 'ready' when waiting is not null then 'waiting' else 'running' end,
    'notice',case when n=0 then 'draft' when done=n and failed>0 then 'interview_failed' else waiting end,
    'completed',done,'total',n);
end $$;
revoke all on function lead_store.schedule_email_pilot(uuid),lead_store.on_pilot_input(),lead_store.on_pilot_draft_save(),
  public.set_pilot_target(uuid,uuid,text,text),public.claim_pilot_interview(),
  public.dispatch_pilot_interview(uuid,uuid,uuid,text,text,text),
  public.finish_pilot_interview(uuid,uuid,uuid,text,text,text,text,integer),public.email_pilot_progress(uuid,uuid)
  from public,anon,authenticated;
grant execute on function lead_store.schedule_email_pilot(uuid),lead_store.on_pilot_input(),lead_store.on_pilot_draft_save(),
  public.set_pilot_target(uuid,uuid,text,text),public.claim_pilot_interview(),
  public.dispatch_pilot_interview(uuid,uuid,uuid,text,text,text),
  public.finish_pilot_interview(uuid,uuid,uuid,text,text,text,text,integer),public.email_pilot_progress(uuid,uuid)
  to service_role;
