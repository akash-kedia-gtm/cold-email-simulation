-- A group can complete with zero selections. Keep its receipt independently of the snapshots.
create table lead_store.simulation_runs (
  simulation_id uuid primary key,
  campaign_id uuid not null references public.campaigns(campaign_id) on delete cascade,
  shortlist_hash text not null check (shortlist_hash ~ '^[0-9a-f]{64}$'),
  group_results jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (campaign_id, simulation_id)
);

create table public.simulations (
  campaign_id uuid not null,
  simulation_id uuid not null,
  persona_id uuid not null,
  lead_group_numbers integer[] not null,
  persona_snapshot jsonb not null check (jsonb_typeof(persona_snapshot) = 'object'
    and persona_snapshot ? 'persona_id' and persona_snapshot->>'persona_id' = persona_id::text),
  selected_at timestamptz not null default now(),
  primary key (simulation_id, persona_id),
  foreign key (campaign_id, simulation_id)
    references lead_store.simulation_runs(campaign_id, simulation_id) on delete cascade
);
create index simulations_campaign_run on public.simulations(campaign_id, simulation_id);

alter table lead_store.simulation_runs enable row level security;
alter table public.simulations enable row level security;
revoke all on lead_store.simulation_runs, public.simulations from public, anon, authenticated;
grant select, insert, update on lead_store.simulation_runs, public.simulations to service_role;

create function public.read_simulation_run(p_campaign uuid, p_owner uuid, p_simulation uuid)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  run lead_store.simulation_runs%rowtype;
begin
  if not exists (select from public.campaigns where campaign_id=p_campaign and user_id=p_owner) then
    raise sqlstate 'PT404' using message='Campaign not found.';
  end if;
  select * into run from lead_store.simulation_runs where simulation_id=p_simulation;
  if not found then return null; end if;
  if run.campaign_id <> p_campaign then
    raise sqlstate 'PT404' using message='Simulation not found for this campaign.';
  end if;
  return jsonb_build_object('shortlist_hash',run.shortlist_hash,'group_results',run.group_results);
end $$;

create function public.save_simulation_group(p_campaign uuid, p_owner uuid, p_simulation uuid,
  p_shortlist_hash text, p_group integer, p_ids uuid[], p_candidate_count integer, p_model text, p_request_id text)
returns jsonb language plpgsql volatile security invoker set search_path='' as $$
declare
  run lead_store.simulation_runs%rowtype;
  receipt jsonb;
  reused integer;
  inserted integer;
begin
  if not exists (select from public.campaigns where campaign_id=p_campaign and user_id=p_owner) then
    raise sqlstate 'PT404' using message='Campaign not found.';
  end if;
  if p_simulation is null or p_shortlist_hash is null or p_shortlist_hash !~ '^[0-9a-f]{64}$'
    or p_group is null or p_group < 1 or p_candidate_count is null or p_candidate_count not between 1 and 100
    or p_ids is null or cardinality(p_ids) > p_candidate_count
    or (select count(distinct id) from unnest(p_ids) id) <> cardinality(p_ids) then
    raise sqlstate 'PT400' using message='Invalid simulation selection.';
  end if;

  insert into lead_store.simulation_runs(simulation_id,campaign_id,shortlist_hash)
    values (p_simulation,p_campaign,p_shortlist_hash) on conflict (simulation_id) do nothing;
  select * into strict run from lead_store.simulation_runs where simulation_id=p_simulation for update;
  if run.campaign_id <> p_campaign then
    raise sqlstate 'PT404' using message='Simulation not found for this campaign.';
  end if;
  if run.shortlist_hash <> p_shortlist_hash then
    raise sqlstate 'PT409' using message='This simulation belongs to a different shortlist.';
  end if;
  receipt := run.group_results->(p_group::text);
  if receipt is not null then return receipt; end if;

  -- Keep the first full snapshot, even when another group selects the same person later.
  update public.simulations set lead_group_numbers=array_append(lead_group_numbers,p_group)
    where simulation_id=p_simulation and persona_id=any(p_ids);
  get diagnostics reused = row_count;
  insert into public.simulations(campaign_id,simulation_id,persona_id,lead_group_numbers,persona_snapshot)
    select p_campaign,p_simulation,p.persona_id,array[p_group],to_jsonb(p)
    from public.synthetic_personas p
    where p.persona_id=any(p_ids) and not exists (
      select from public.simulations s where s.simulation_id=p_simulation and s.persona_id=p.persona_id);
  get diagnostics inserted = row_count;
  if reused + inserted <> cardinality(p_ids) then
    raise sqlstate 'PT409' using message='A selected persona has no full source profile. No selection was saved for this group.';
  end if;

  receipt := jsonb_build_object('campaign_id',p_campaign,'simulation_id',p_simulation,'group_number',p_group,
    'shortlist_hash',p_shortlist_hash,'selected_persona_ids',to_jsonb(p_ids),'candidate_count',p_candidate_count,
    'model',p_model,'request_id',p_request_id);
  update lead_store.simulation_runs set group_results=group_results || jsonb_build_object(p_group::text,receipt)
    where simulation_id=p_simulation;
  return receipt;
end $$;

revoke all on function public.read_simulation_run(uuid,uuid,uuid),
  public.save_simulation_group(uuid,uuid,uuid,text,integer,uuid[],integer,text,text) from public,anon,authenticated;
grant execute on function public.read_simulation_run(uuid,uuid,uuid),
  public.save_simulation_group(uuid,uuid,uuid,text,integer,uuid[],integer,text,text) to service_role;
