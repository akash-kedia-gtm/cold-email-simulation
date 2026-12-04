create or replace function public.group_campaign_audience(p_campaign uuid, p_owner uuid)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare result jsonb;
begin
  if not exists (select from public.campaigns where campaign_id = p_campaign and user_id = p_owner) then
    raise sqlstate 'PT404' using message = 'Campaign not found.';
  end if;

  -- Match header names per upload. Original cell text is used for every group.
  with aliases(field, labels) as (values
    ('company', array['company','companyname','organization','organisation']),
    ('job_title', array['jobtitle','title','currentjobtitle','currenttitle','positiontitle']),
    ('role', array['department','departments','function','jobfunction','businessfunction','jobdepartment','role']),
    ('seniority', array['seniority','senioritylevel','jobseniority','jobsenioritylevel','managementlevel','joblevel']),
    ('location', array['location','city','region','country'])
  ), matched as (
    select distinct on (i.import_id, a.field) i.import_id, a.field, h.col->>'key' as key
    from lead_store.imports i
    cross join lateral jsonb_array_elements(i.columns) with ordinality h(col, ord)
    cross join lateral (select regexp_replace(lower(h.col->>'label'), '[^a-z0-9]', '', 'g') as label) n
    join aliases a on n.label = any(a.labels)
    where i.campaign_id = p_campaign
    order by i.import_id, a.field, array_position(a.labels, n.label), h.ord
  ), headers as (
    select import_id, max(key) filter (where field = 'company') as company,
           max(key) filter (where field = 'job_title') as job_title,
           max(key) filter (where field = 'role') as role,
           max(key) filter (where field = 'seniority') as seniority,
           max(key) filter (where field = 'location') as location
    from matched group by import_id
  ), audience as (
    select (to_jsonb(r)->>h.company) collate "C" as company,
           (to_jsonb(r)->>h.job_title) collate "C" as job_title,
           (to_jsonb(r)->>h.role) collate "C" as role,
           (to_jsonb(r)->>h.seniority) collate "C" as seniority,
           (to_jsonb(r)->>h.location) collate "C" as location, count(*) as rows
    from public."uploaded-leads" r left join headers h using (import_id)
    where r.campaign_id = p_campaign and r.user_id = p_owner
    group by 1, 2, 3, 4, 5
  )
  select jsonb_build_object('groups', coalesce(jsonb_agg(to_jsonb(a)
           order by a.rows desc, a.company, a.role, a.seniority, a.location, a.job_title), '[]'::jsonb),
           'total_rows', coalesce(sum(a.rows), 0))
    into result from audience a;
  return result;
end $$;

revoke all on function public.group_campaign_audience(uuid, uuid) from public, anon, authenticated;
grant execute on function public.group_campaign_audience(uuid, uuid) to service_role;
