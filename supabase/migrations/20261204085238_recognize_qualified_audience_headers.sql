create or replace function public.group_campaign_audience(p_campaign uuid, p_owner uuid)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare result jsonb;
begin
  if not exists (select from public.campaigns where campaign_id = p_campaign and user_id = p_owner) then
    raise sqlstate 'PT404' using message = 'Campaign not found.';
  end if;

  -- The order within each list breaks ties between nonempty columns of the same upload.
  -- Scoped export headers keep the source qualifier in the normalized label, e.g. Industry (company).
  with aliases(field, labels) as (values
    ('industry', array[
      'industry','industries','companyindustry','accountindustry','employerindustry','organizationindustry',
      'organisationindustry','industrycompany','industryaccount','industryorganization','industryorganisation',
      'primaryindustry','industryname','industrysector','businesssector',
      'companysector','sector','industryvertical','marketvertical','businessvertical','vertical'
    ]),
    ('department', array[
      'department','departments','contactdepartment','employeedepartment','jobdepartment','departmentname',
      'departmenttitle','titledepartment','departmentjobtitle','jobtitledepartment','departmentsjobtitle',
      'departmentcontact','dept','depts','jobfunction','jobfunctions','businessfunction','functionalarea','function','functions',
      'departmentfunction','team','functionalrole','role'
    ]),
    ('seniority', array[
      'seniority','senioritylevel','senioritylevels','contactseniority','jobseniority','jobsenioritylevel',
      'senioritytitle','titleseniority','seniorityjobtitle','jobtitleseniority','senioritycontact',
      'levelofseniority','managementlevel','managementseniority','joblevel','positionlevel',
      'careerlevel','hierarchylevel','professionallevel'
    ]),
    ('country', array[
      'country','contactcountry','personcountry','leadcountry','employeecountry','countryofresidence',
      'residencecountry','countrycontactlocation','contactlocationcountry','countrycontact','countryperson',
      'countrylocation','countryname','locationcountry','countryregion','contactcountryregion',
      'countrycode','isocountrycode'
    ])
  ), matched as materialized (
    select i.import_id, a.field, h.col->>'key' as key,
           array_position(a.labels, n.label) as priority, h.ord
    from lead_store.imports i
    cross join lateral jsonb_array_elements(i.columns) with ordinality h(col, ord)
    cross join lateral (select regexp_replace(lower(h.col->>'label'), '[^a-z0-9]', '', 'g') as label) n
    join aliases a on n.label = any(a.labels)
    where i.campaign_id = p_campaign
  ), audience as (
    select g.industry, g.department, g.seniority, g.country, count(*) as rows
    from public."uploaded-leads" r
    cross join lateral (
      select max(value) filter (where field = 'industry') collate "C" as industry,
             max(value) filter (where field = 'department') collate "C" as department,
             max(value) filter (where field = 'seniority') collate "C" as seniority,
             max(value) filter (where field = 'country') collate "C" as country
      from (
        select distinct on (m.field) m.field, v.value
        from jsonb_each_text(to_jsonb(r)) cell(key, raw_value)
        join matched m on m.import_id = r.import_id and m.key = cell.key
        cross join lateral (values (nullif(btrim(cell.raw_value, E' \t\r\n'), ''))) v(value)
        where v.value is not null
        order by m.field, m.priority, m.ord
      ) chosen
    ) g
    where r.campaign_id = p_campaign and r.user_id = p_owner
    group by g.industry, g.department, g.seniority, g.country
  )
  select jsonb_build_object('groups', coalesce(jsonb_agg(to_jsonb(a)
           order by a.rows desc, a.industry, a.department, a.seniority, a.country), '[]'::jsonb),
           'total_rows', coalesce(sum(a.rows), 0))
    into result from audience a;
  return result;
end $$;

revoke all on function public.group_campaign_audience(uuid, uuid) from public, anon, authenticated;
grant execute on function public.group_campaign_audience(uuid, uuid) to service_role;
