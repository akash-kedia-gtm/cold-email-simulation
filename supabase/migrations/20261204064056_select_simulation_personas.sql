create index synthetic_personas_plan_persona_idx on public.synthetic_personas
  ((generation_metadata->>'database_plan_id'), persona_id);

create table public.persona_selection_runs (
  campaign_id uuid not null references public.campaigns(campaign_id) on delete cascade,
  user_id uuid not null,
  simulation_id uuid not null,
  revision integer not null,
  state jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (campaign_id, user_id, simulation_id)
);
alter table public.persona_selection_runs enable row level security;
revoke all on public.persona_selection_runs from public, anon, authenticated, service_role;
grant select, insert, update on public.persona_selection_runs to service_role;

create function public.save_persona_selection(p_campaign uuid, p_owner uuid, p_run uuid,
  p_revision integer, p_state jsonb) returns boolean
language plpgsql security invoker set search_path = '' as $$
begin
  if p_revision = -1 then
    insert into public.persona_selection_runs (campaign_id, user_id, simulation_id, revision, state)
      select p_campaign, p_owner, p_run, 0, p_state
      from public.campaigns where campaign_id = p_campaign and user_id = p_owner
      on conflict do nothing;
  else
    update public.persona_selection_runs set state = p_state, revision = p_revision + 1,
      updated_at = now() where campaign_id = p_campaign and user_id = p_owner
      and simulation_id = p_run and revision = p_revision;
  end if;
  return found;
end
$$;

-- Freeze the list of candidates when the server opens a selected chunk. A scalar
-- JSON array keeps the complete membership independent of PostgREST row limits.
create function public.persona_chunk_members(p_chunk uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(p.persona_id order by p.persona_id), '[]'::jsonb)
  from public.synthetic_personas p where p.generation_metadata->>'database_plan_id' = p_chunk::text
$$;

create function public.persona_selection_profiles(p_chunk uuid, p_ids uuid[]) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(profile) order by profile.persona_id), '[]'::jsonb)
  from (
    select p.persona_id, p.current_title, p.job_function, p.seniority, p.responsibilities,
      p.decision_scope, p.work_profile->>'role_focus' as role_focus,
      p.work_profile->>'direct_team_size' as direct_team_size, p.company_name, p.industry,
      p.company_size_band, p.company_stage, p.city_or_region, p.country
    from public.synthetic_personas p
    where p.persona_id = any(p_ids) and p.generation_metadata->>'database_plan_id' = p_chunk::text
  ) profile
$$;

revoke all on function public.save_persona_selection(uuid,uuid,uuid,integer,jsonb),
  public.persona_chunk_members(uuid), public.persona_selection_profiles(uuid,uuid[])
  from public, anon, authenticated;
grant execute on function public.save_persona_selection(uuid,uuid,uuid,integer,jsonb),
  public.persona_chunk_members(uuid), public.persona_selection_profiles(uuid,uuid[]) to service_role;
