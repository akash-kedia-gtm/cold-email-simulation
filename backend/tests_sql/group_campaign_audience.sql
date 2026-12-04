-- Run in a migrated test database with a role that can create campaign fixtures.
begin;
do $$
declare
  campaign uuid := gen_random_uuid();
  owner_id uuid := gen_random_uuid();
  actual jsonb;
begin
  insert into public.campaigns(campaign_id,user_id,type,tags,daily_limit)
    values (campaign,owner_id,'Email Sequence','{}',25);

  perform public.upload_campaign_leads(campaign,owner_id,gen_random_uuid(),'fixture-a',
    '["Industry","Sector","Departments","Job_Function","Seniority","Management Level","Country","Contact Country","Company Country","City","Title"]',
    '[[" Software ","Retail","GTM","Finance","VP","Junior","India","UK","US","Mumbai","VP Sales"],
      ["","Software"," ","GTM","","VP","","India","UK","Delhi","VP Partnerships"],
      ["","","","","","","","","US","Boston","Director"]]');
  perform public.upload_campaign_leads(campaign,owner_id,gen_random_uuid(),'fixture-b',
    '["COMPANY-INDUSTRY","dEpT.","Job Level","Country/Region","Company"]',
    '[["Software","GTM","VP","India","Different employer"]]');
  perform public.upload_campaign_leads(campaign,owner_id,gen_random_uuid(),'fixture-c',
    '["Title","Company Country","Company"]','[["CEO","UK","Acme"]]');

  perform public.upload_campaign_leads(campaign,owner_id,gen_random_uuid(),'fixture-scoped',
    '["Industry (company)","Department (title)","Seniority (title)","Country (contact location)","Country (company location)"]',
    '[["Insurance","Human Resources","C-suite","India","UK"],
      ["Insurance","Human Resources","C-suite","India","US"]]');
  perform public.upload_campaign_leads(campaign,owner_id,gen_random_uuid(),'fixture-mixed',
    '["Industry","Industry (company)","Department (job title)","Seniority (job title)","Country (company location)","Location"]',
    '[["Software","Insurance","GTM","VP","UK","London"]]');

  actual := public.group_campaign_audience(campaign,owner_id);
  if actual <> '{"total_rows":8,"groups":[
       {"industry":"Software","department":"GTM","seniority":"VP","country":"India","rows":3},
       {"industry":"Insurance","department":"Human Resources","seniority":"C-suite","country":"India","rows":2},
       {"industry":null,"department":null,"seniority":null,"country":null,"rows":2},
       {"industry":"Software","department":"GTM","seniority":"VP","country":null,"rows":1}]}'::jsonb then
    raise exception 'Unexpected grouping for aliases, precedence or missing fields: %', actual;
  end if;
  begin
    perform public.group_campaign_audience(campaign,gen_random_uuid());
    raise exception 'Grouping accepted the wrong campaign owner';
  exception when sqlstate 'PT404' then null;
  end;
end $$;
rollback;
