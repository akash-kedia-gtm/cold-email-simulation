-- Durable preparation work. Only the stage, state and public notice reach the progress screen.
create table lead_store.campaign_preparations (
  campaign_id uuid primary key references public.campaigns(campaign_id) on delete cascade,
  stage text not null default 'persona_embeddings'
    check (stage in ('persona_embeddings','grouping','group_embeddings','matching','confirming','saving')),
  state text not null default 'queued'
    check (state in ('queued','running','waiting','ready','no_matches','no_leads','failed')),
  notice text,
  claim_id uuid,
  simulation_id uuid references lead_store.simulation_runs(simulation_id) on delete set null,
  available_at timestamptz not null default now(),
  attempts integer not null default 0,
  work jsonb
);
alter table lead_store.campaign_preparations enable row level security;
revoke all on lead_store.campaign_preparations from public,anon,authenticated;
grant select,insert,update on lead_store.campaign_preparations to service_role;
create index campaign_preparation_due on lead_store.campaign_preparations(available_at)
  where state in ('queued','running','waiting');

-- The group merge and the job invalidation commit together, including for edits and deletes.
create or replace function lead_store.refresh_campaign_groups(p_campaign uuid, p_owner uuid)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  merge into public."grouped-sql" g using (
    select ord, item->>'industry' as industry, item->>'department' as department,
           item->>'seniority' as seniority, item->>'country' as country,
           (item->>'rows')::bigint as lead_count
    from jsonb_array_elements(lead_store.group_campaign_audience(p_campaign,p_owner)->'groups')
      with ordinality as src(item,ord)
  ) s on g.campaign_id = p_campaign and
    array[g.industry,g.department,g.seniority,g.country] = array[s.industry,s.department,s.seniority,s.country]
  when matched and (g.group_number,g.lead_count) <> (s.ord,s.lead_count) then
    update set group_number=s.ord, lead_count=s.lead_count
  when not matched by target then
    insert (campaign_id,group_number,industry,department,seniority,country,lead_count)
    values (p_campaign,s.ord,s.industry,s.department,s.seniority,s.country,s.lead_count)
  when not matched by source and g.campaign_id=p_campaign then delete;
  if found then
    insert into lead_store.campaign_preparations(campaign_id) values (p_campaign)
    on conflict (campaign_id) do update set stage='persona_embeddings',state='queued',notice=null,
      claim_id=null,simulation_id=null,available_at=now(),attempts=0,work=null;
  end if;
end $$;

create function public.campaign_preparation_status(p_campaign uuid,p_owner uuid,p_start boolean)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare progress jsonb;
begin
  if not exists(select from public.campaigns where campaign_id=p_campaign and user_id=p_owner) then
    raise sqlstate 'PT404' using message='Campaign not found.';
  end if;
  if p_start and exists(select from public."grouped-sql" where campaign_id=p_campaign) then
    insert into lead_store.campaign_preparations(campaign_id) values(p_campaign)
    on conflict (campaign_id) do update set state='queued',notice=null,attempts=0,available_at=now()
      where campaign_preparations.state='failed' and campaign_preparations.notice is distinct from 'size';
  end if;
  select jsonb_build_object('stage',stage,'state',state,'notice',notice) into progress
    from lead_store.campaign_preparations where campaign_id=p_campaign;
  return coalesce(progress,jsonb_build_object('stage','grouping','state','no_leads','notice',null));
end $$;

create function public.claim_campaign_preparation()
returns jsonb language sql volatile security invoker set search_path='' as $$
  with picked as (
    select j.campaign_id from lead_store.campaign_preparations j
    where j.state in ('queued','running','waiting') and j.available_at<=clock_timestamp()
    order by j.available_at,j.campaign_id limit 1 for update skip locked
  ), claimed as (
    update lead_store.campaign_preparations j set state='running',claim_id=gen_random_uuid(),
      available_at=clock_timestamp()+interval '3 minutes'
    from picked where j.campaign_id=picked.campaign_id returning j.*
  )
  select jsonb_build_object('campaign_id',j.campaign_id,'owner',c.user_id,'claim_id',j.claim_id,
    'stage',j.stage,'work',j.work,'attempts',j.attempts)
  from claimed j join public.campaigns c using(campaign_id);
$$;

create function public.advance_campaign_preparation(p_campaign uuid,p_claim uuid,p_stage text,p_state text,
  p_notice text default null,p_delay integer default 0,p_attempts integer default 0,p_work jsonb default null)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
  update lead_store.campaign_preparations set stage=p_stage,state=p_state,notice=p_notice,
    available_at=clock_timestamp()+make_interval(secs=>greatest(p_delay,0)),attempts=p_attempts,claim_id=null,
    work=case when p_state in ('ready','no_matches','no_leads') then null else coalesce(p_work,work) end
  where campaign_id=p_campaign and claim_id=p_claim;
  return found;
end $$;

-- Existing manual or automatic runs for this exact shortlist can supply confirmed decisions.
create function public.preparation_saved_run(p_campaign uuid,p_owner uuid,p_hash text)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('simulation_id',r.simulation_id,'decisions',r.group_results)
  from lead_store.simulation_runs r join public.campaigns c using(campaign_id)
  where r.campaign_id=p_campaign and c.user_id=p_owner and r.shortlist_hash=p_hash
  order by r.created_at desc,r.simulation_id limit 1;
$$;

create function public.finish_campaign_preparation(p_campaign uuid,p_owner uuid,p_claim uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
declare job lead_store.campaign_preparations%rowtype; g jsonb; decision jsonb; ids uuid[]; has_matches boolean := false;
begin
  if not exists(select from public.campaigns where campaign_id=p_campaign and user_id=p_owner) then
    raise sqlstate 'PT404' using message='Campaign not found.';
  end if;
  select * into job from lead_store.campaign_preparations where campaign_id=p_campaign
    and claim_id=p_claim and stage='saving' for update;
  if not found then return false; end if;
  for g in select value from jsonb_array_elements(job.work->'shortlist'->'matched_groups') loop
    decision:=job.work->'decisions'->(g->>'group_number');
    if jsonb_typeof(decision->'selected_persona_ids') is distinct from 'array' then
      raise sqlstate 'PT409' using message='Group confirmation is incomplete.';
    end if;
    ids:=array(select value::uuid from jsonb_array_elements_text(decision->'selected_persona_ids'));
    decision:=public.save_simulation_group(p_campaign,p_owner,(job.work->>'simulation_id')::uuid,
      job.work->'shortlist'->>'shortlist_hash',(g->>'group_number')::integer,ids,
      jsonb_array_length(job.work->'shortlist'->'candidates'),decision->>'model',decision->>'request_id');
    has_matches:=has_matches or jsonb_array_length(decision->'selected_persona_ids')>0;
  end loop;
  update lead_store.campaign_preparations set state=case when has_matches then 'ready' else 'no_matches' end,
    notice=null,claim_id=null,simulation_id=(job.work->>'simulation_id')::uuid,work=null,attempts=0 where campaign_id=p_campaign;
  return true;
end $$;

revoke all on function public.campaign_preparation_status(uuid,uuid,boolean),public.claim_campaign_preparation(),
  public.advance_campaign_preparation(uuid,uuid,text,text,text,integer,integer,jsonb),
  public.preparation_saved_run(uuid,uuid,text),public.finish_campaign_preparation(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.campaign_preparation_status(uuid,uuid,boolean),public.claim_campaign_preparation(),
  public.advance_campaign_preparation(uuid,uuid,text,text,text,integer,integer,jsonb),
  public.preparation_saved_run(uuid,uuid,text),public.finish_campaign_preparation(uuid,uuid,uuid) to service_role;
