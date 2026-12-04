-- Exercise the same RPCs as the Python server. All fixture data is rolled back.
begin;
set local role service_role;

do $$
declare
  first_campaign uuid := gen_random_uuid();
  other_campaign uuid := gen_random_uuid();
  owner_id uuid := gen_random_uuid();
  other_owner uuid := gen_random_uuid();
  upload_id uuid := gen_random_uuid();
  headers jsonb := '["Industry (company)","Department (title)","Seniority (title)","Country (contact location)"]';
  leads jsonb := '[["Software","Sales","VP","India"],["Software","Sales","VP","India"],["","","",""]]';
  edited_lead text;
  groups jsonb;
begin
  insert into public.campaigns(campaign_id, user_id, type, tags, daily_limit)
    values (first_campaign, owner_id, 'Email Sequence', '{}', 25),
           (other_campaign, other_owner, 'Email Sequence', '{}', 25);
  perform public.upload_campaign_leads(first_campaign, owner_id, upload_id, 'first', headers, leads);
  perform public.upload_campaign_leads(first_campaign, owner_id, upload_id, 'first', headers, leads);
  perform public.upload_campaign_leads(first_campaign, owner_id, gen_random_uuid(), 'next',
    '["Sector","Dept","Job Level","Country"]', '[["Software","Sales","VP","India"]]');
  perform public.upload_campaign_leads(other_campaign, other_owner, gen_random_uuid(), 'other',
    headers, '[["Software","Sales","VP","India"]]');

  select jsonb_agg(jsonb_build_array(industry, department, seniority, country, lead_count) order by group_number)
    into groups from public."grouped-sql" where campaign_id = first_campaign;
  if groups is distinct from '[["Software","Sales","VP","India",3],[null,null,null,null,1]]'::jsonb then
    raise exception 'Incorrect stored groups after CSV uploads and retry: %', groups;
  end if;

  select lead_id::text into strict edited_lead from public."uploaded-leads"
    where import_id = upload_id and row_number = 1;
  perform public.change_campaign_leads(first_campaign, owner_id, jsonb_build_array(jsonb_build_object(
    'id', edited_lead, 'values', jsonb_build_object('Country (contact location)', 'UK'))), '[]');
  if (select lead_count from public."grouped-sql" where campaign_id = first_campaign and country = 'India') is distinct from 2
     or (select lead_count from public."grouped-sql" where campaign_id = first_campaign and country = 'UK') is distinct from 1 then
    raise exception 'An edited lead did not move between the stored groups';
  end if;
  groups := public.group_campaign_audience(first_campaign, owner_id);
  if groups is distinct from lead_store.group_campaign_audience(first_campaign, owner_id) then
    raise exception 'The persisted groups differ from the grouping query';
  end if;
  begin
    perform public.group_campaign_audience(first_campaign, other_owner);
    raise exception 'A different owner could read the campaign groups';
  exception when sqlstate 'PT404' then null;
  end;

  -- A later invalid field must roll back an earlier deletion in the same request.
  begin
    perform public.change_campaign_leads(first_campaign, owner_id,
      jsonb_build_array(jsonb_build_object('id', edited_lead, 'values', '{"not a fixture column":"x"}'::jsonb)),
      jsonb_build_array(edited_lead));
    raise exception 'Invalid edit was accepted';
  exception when sqlstate 'PT400' then null;
  end;
  if groups is distinct from public.group_campaign_audience(first_campaign, owner_id)
     or groups is distinct from lead_store.group_campaign_audience(first_campaign, owner_id) then
    raise exception 'A failed edit changed the source leads or the saved counts';
  end if;
  perform public.change_campaign_leads(first_campaign, owner_id, '[]',
    (select jsonb_agg(lead_id::text) from public."uploaded-leads" where campaign_id = first_campaign));
  if exists (select from public."grouped-sql" where campaign_id = first_campaign)
     or public.group_campaign_audience(first_campaign, owner_id) <> '{"groups":[],"total_rows":0}'::jsonb
     or (select sum(lead_count) from public."grouped-sql" where campaign_id = other_campaign) is distinct from 1 then
    raise exception 'Lead deletion left stale groups or changed a different campaign';
  end if;
end
$$;
rollback;
