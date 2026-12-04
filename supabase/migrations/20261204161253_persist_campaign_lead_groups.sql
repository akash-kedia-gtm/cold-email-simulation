-- Each campaign has its own ordered set of groups. Group numbers are positions
-- in the current result, so edits can change a group's position.
create table public."grouped-sql" (
  campaign_id uuid not null references public.campaigns(campaign_id) on delete cascade,
  group_number bigint not null check (group_number > 0),
  industry text,
  department text,
  seniority text,
  country text,
  lead_count bigint not null check (lead_count > 0),
  primary key (campaign_id, group_number)
);

alter table public."grouped-sql" enable row level security;
revoke all on public."grouped-sql" from public, anon, authenticated, service_role;
grant select, insert, delete on public."grouped-sql" to service_role;

-- Reuse the existing CSV alias, blank-value and grouping logic as the writer's
-- source of truth. The public read RPC below retains its original JSON contract.
alter function public.group_campaign_audience(uuid, uuid) set schema lead_store;
alter function public.change_campaign_leads(uuid, uuid, jsonb, jsonb) set schema lead_store;

create function lead_store.refresh_campaign_groups(p_campaign uuid, p_owner uuid)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  delete from public."grouped-sql" where campaign_id = p_campaign;
  insert into public."grouped-sql" (campaign_id, group_number, industry, department, seniority, country, lead_count)
  select p_campaign, g.ord, g.item->>'industry', g.item->>'department',
         g.item->>'seniority', g.item->>'country', (g.item->>'rows')::bigint
  from jsonb_array_elements(lead_store.group_campaign_audience(p_campaign, p_owner)->'groups')
    with ordinality as g(item, ord);
end
$$;

-- Take the same per-campaign lock before either write path touches the leads.
-- A failed write or refresh rolls back the lead changes and their groups together.
create or replace function public.upload_campaign_leads(p_campaign uuid, p_owner uuid, p_import uuid,
  p_fingerprint text, p_headers jsonb, p_rows jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('campaign-groups:' || p_campaign::text, 0));
  perform lead_store.write_import(p_campaign, p_owner, p_import, p_fingerprint, p_headers, p_rows);
  perform lead_store.refresh_campaign_groups(p_campaign, p_owner);
end
$$;

create function public.change_campaign_leads(p_campaign uuid, p_owner uuid, p_changes jsonb, p_delete jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('campaign-groups:' || p_campaign::text, 0));
  perform lead_store.change_campaign_leads(p_campaign, p_owner, p_changes, p_delete);
  if jsonb_array_length(p_delete) > 0 or exists (
    select from jsonb_array_elements(p_changes) edit where (edit->'values') <> '{}'::jsonb
  ) then
    perform lead_store.refresh_campaign_groups(p_campaign, p_owner);
  end if;
end
$$;

create function public.group_campaign_audience(p_campaign uuid, p_owner uuid)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare result jsonb;
begin
  if not exists (select from public.campaigns where campaign_id = p_campaign and user_id = p_owner) then
    raise sqlstate 'PT404' using message = 'Campaign not found.';
  end if;
  select jsonb_build_object(
    'groups', coalesce(jsonb_agg(jsonb_build_object('industry', industry, 'department', department,
      'seniority', seniority, 'country', country, 'rows', lead_count) order by group_number), '[]'::jsonb),
    'total_rows', coalesce(sum(lead_count), 0)
  ) into result from public."grouped-sql" where campaign_id = p_campaign;
  return result;
end
$$;

revoke all on function lead_store.refresh_campaign_groups(uuid, uuid),
  public.change_campaign_leads(uuid, uuid, jsonb, jsonb),
  public.group_campaign_audience(uuid, uuid) from public, anon, authenticated;
grant execute on function lead_store.refresh_campaign_groups(uuid, uuid),
  public.change_campaign_leads(uuid, uuid, jsonb, jsonb),
  public.group_campaign_audience(uuid, uuid) to service_role;

-- Also initialize campaigns that already have leads when installing this migration.
lock table public."uploaded-leads" in share row exclusive mode;
do $$
declare c record;
begin
  for c in select campaign_id, user_id from public.campaigns campaign
           where exists (select from public."uploaded-leads" l where l.campaign_id = campaign.campaign_id)
  loop
    perform lead_store.refresh_campaign_groups(c.campaign_id, c.user_id);
  end loop;
end
$$;
