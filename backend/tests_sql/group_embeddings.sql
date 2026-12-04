-- Check leases, row identity, configuration, reranking and retries through the app's RPCs.
begin;
set local role service_role;
do $$
declare
  c uuid := gen_random_uuid();
  owner_id uuid := gen_random_uuid();
  model text := 'thenlper/gte-base';
  rev text := 'c078288308d8dee004ab72c6191778064285ec0c';
  t text := 'group-v1';
  headers jsonb := '["Industry","Departments","Seniority","Country"]';
  job record;
  old_claim uuid;
  payload jsonb;
  unit_vector jsonb := to_jsonb(array[1.] || array_fill(0.,array[767]));
begin
  insert into public.campaigns(campaign_id,user_id,type,tags,daily_limit) values(c,owner_id,'Email Sequence','{}',25);
  perform public.upload_campaign_leads(c,owner_id,gen_random_uuid(),'initial',headers,
    '[["SaaS","Sales","Director","India"],["SaaS","Sales","Director","India"],["Banking","Finance","VP","UK"]]');
  for job in select * from public.claim_group_embeddings(c,16,model,rev,t,true) loop
    if job.industry='Banking' then old_claim:=job.claim_id; continue; end if;
    payload:=jsonb_build_array(jsonb_build_object('claim_id',job.claim_id,'campaign_id',c,
      'status','ready','hash',repeat('a',64),'embedding',unit_vector));
    if public.finish_group_embeddings(payload)<>1 then raise exception 'Missing initial save'; end if;
  end loop;
  perform public.upload_campaign_leads(c,owner_id,gen_random_uuid(),'rerank',headers,
    '[["Banking","Finance","VP","UK"],["Banking","Finance","VP","UK"]]');
  if (select group_number from public."grouped-sql" where campaign_id=c and embedding_status='ready') is distinct from 2 then
    raise exception 'Reranking lost the ready embedding';
  end if;
  payload:=jsonb_build_array(jsonb_build_object('claim_id',old_claim,'campaign_id',c,'status','failed','hash',repeat('b',64),'error','test failure'));
  if public.finish_group_embeddings(payload)<>1 then raise exception 'Claim lost during reorder'; end if;
  if exists(select from public.claim_group_embeddings(c,16,model,rev,t,true)) then raise exception 'Unchanged rows reclaimed'; end if;
  perform public.campaign_embedding_status(c,owner_id,true);
  select * into strict job from public.claim_group_embeddings(c,16,model,rev,t,true);
  if job.industry<>'Banking' or job.claim_id=old_claim then raise exception 'Failed retry'; end if;
  if public.finish_group_embeddings(payload)<>0 then raise exception 'Accepted stale result'; end if;
  update public."grouped-sql" set embedding_updated_at=now()-interval '11 minutes' where campaign_id=c and group_number=job.group_number;
  old_claim:=job.claim_id;
  select * into strict job from public.claim_group_embeddings(c,16,model,rev,t);
  if job.claim_id=old_claim then raise exception 'Lease not replaced'; end if;
  perform public.change_campaign_leads(c,owner_id,jsonb_build_array(jsonb_build_object('id',
    (select min(lead_id)::text from public."uploaded-leads" where campaign_id=c and "Industry"='SaaS'),
    'values','{"Departments":"Engineering"}'::jsonb)),'[]');
  if not exists(select from public.claim_group_embeddings(c,16,model,rev,t) where department='Engineering') then
    raise exception 'Edited lead group was not queued';
  end if;
  update public."grouped-sql" set department='Changed' where embedding_claim_id=job.claim_id;
  if public.finish_group_embeddings(jsonb_build_array(jsonb_build_object('campaign_id',c,'claim_id',job.claim_id,
     'status','ready','hash',repeat('d',64),'embedding',unit_vector)))<>0 then raise exception 'Accepted result after attribute edit'; end if;
  update public."grouped-sql" set embedding_template_version='previous' where campaign_id=c and embedding_status='ready';
  if not exists(select from public.claim_group_embeddings(c,16,model,rev,t,true) where industry='SaaS' and department='Sales') then
    raise exception 'Old template was not requeued';
  end if;
  begin
    perform public.campaign_embedding_status(c,gen_random_uuid(),true);
    raise exception 'Cross-owner retry accepted';
  exception when sqlstate 'PT404' then null;
  end;
end $$;
rollback;
