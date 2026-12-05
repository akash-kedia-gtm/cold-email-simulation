-- Run against a populated persona catalog. The campaigns and all snapshots roll back.
begin;
set local role service_role;
do $$
declare
  campaign uuid := gen_random_uuid(); owner_id uuid := gen_random_uuid(); other uuid := gen_random_uuid();
  sim uuid := gen_random_uuid(); fresh uuid := gen_random_uuid(); empty_run uuid := gen_random_uuid();
  failed_run uuid := gen_random_uuid(); h text := repeat('a',64);
  ids uuid[]; receipt jsonb; replay jsonb; checkpoint jsonb;
begin
  insert into public.campaigns(campaign_id,user_id,type,tags,daily_limit)
    values (campaign,owner_id,'Email Sequence','{}',25),(other,owner_id,'Email Sequence','{}',25);
  select array_agg(persona_id order by persona_id) into ids from
    (select persona_id from public.synthetic_personas order by persona_id limit 3) sample;
  if cardinality(ids) is distinct from 3 then raise exception 'Test needs three source profiles'; end if;
  receipt := public.save_simulation_group(campaign,owner_id,sim,h,10,ids[1:2],100,'test','request-a');
  if receipt->'selected_persona_ids' <> to_jsonb(ids[1:2]) or receipt->>'simulation_id' <> sim::text or
     receipt->>'campaign_id' <> campaign::text then raise exception 'Incorrect receipt'; end if;
  replay := public.save_simulation_group(campaign,owner_id,sim,h,10,ids[2:3],100,'test','request-b');
  if receipt <> replay then raise exception 'Replay overwrote selection'; end if;
  perform public.save_simulation_group(campaign,owner_id,sim,h,11,ids[2:3],100,'test','request-c');
  if (select count(*) from public.simulations where simulation_id=sim and campaign_id=campaign) <> 3 or
     (select lead_group_numbers from public.simulations where simulation_id=sim and persona_id=ids[2]) <> array[10,11] or
     exists (select from public.simulations s join public.synthetic_personas p using(persona_id)
       where s.simulation_id=sim and s.persona_snapshot is distinct from to_jsonb(p)) then
    raise exception 'Wrong persona snapshot, campaign or group attribution';
  end if;
  checkpoint := public.read_simulation_run(campaign,owner_id,sim);
  if checkpoint->'group_results'->'10' is distinct from receipt then raise exception 'Lost group receipt'; end if;
  begin
    perform public.save_simulation_group(campaign,owner_id,sim,h,12,array[ids[1],gen_random_uuid()],100,'test',null);
    raise exception 'Accepted missing persona'; exception when sqlstate 'PT409' then null;
  end;
  if checkpoint is distinct from public.read_simulation_run(campaign,owner_id,sim) or
    (select lead_group_numbers from public.simulations where simulation_id=sim and persona_id=ids[1]) <> array[10] then
    raise exception 'Missing profile left a partial save';
  end if;
  begin perform public.save_simulation_group(campaign,owner_id,failed_run,h,10,array[gen_random_uuid()],100,'test',null);
    raise exception 'Accepted missing profile for new run'; exception when sqlstate 'PT409' then null;
  end;
  if public.read_simulation_run(campaign,owner_id,failed_run) is not null then raise exception 'Orphan run'; end if;
  begin perform public.save_simulation_group(campaign,owner_id,sim,repeat('b',64),10,ids,100,'test',null);
    raise exception 'Accepted wrong shortlist'; exception when sqlstate 'PT409' then null;
  end;
  begin perform public.save_simulation_group(other,owner_id,sim,h,10,ids,100,'test',null);
    raise exception 'Reused run in another campaign'; exception when sqlstate 'PT404' then null;
  end;
  begin perform public.read_simulation_run(campaign,gen_random_uuid(),sim);
    raise exception 'Wrong owner could read run'; exception when sqlstate 'PT404' then null;
  end;
  begin perform public.save_simulation_group(campaign,gen_random_uuid(),sim,h,10,ids,100,'test',null);
    raise exception 'Wrong owner could write'; exception when sqlstate 'PT404' then null;
  end;
  begin perform public.save_simulation_group(campaign,owner_id,sim,h,12,array[ids[1],ids[1]],100,'test',null);
    raise exception 'Accepted duplicate persona IDs'; exception when sqlstate 'PT400' then null;
  end;
  perform public.save_simulation_group(campaign,owner_id,empty_run,h,10,'{}',100,'test',null);
  if exists(select from public.simulations where simulation_id=empty_run) or
    public.read_simulation_run(campaign,owner_id,empty_run)->'group_results'->'10'->'selected_persona_ids'
    is distinct from '[]'::jsonb then raise exception 'Empty result mishandled'; end if;
  perform public.save_simulation_group(campaign,owner_id,fresh,h,10,ids,100,'test',null);
  if (select count(*) from public.simulations where simulation_id=fresh)<>3 then raise exception 'New run lost profiles'; end if;
end $$;
rollback;
