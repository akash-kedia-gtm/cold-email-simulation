create schema lead_store;
revoke all on schema lead_store from public, anon, authenticated;
grant usage on schema lead_store to service_role;

create table lead_store.imports (
  import_id uuid primary key,
  campaign_id uuid not null references public.campaigns on delete cascade,
  import_order bigint generated always as identity unique,
  fingerprint text not null,
  columns jsonb not null
);
create index on lead_store.imports(campaign_id, import_order);
create table public."uploaded-leads" (
  lead_id bigint generated always as identity primary key,
  user_id uuid not null,
  campaign_id uuid not null references public.campaigns on delete cascade,
  import_id uuid not null references lead_store.imports on delete cascade,
  row_number integer not null,
  lead_status text not null default 'default',
  lead_verified boolean not null default false,
  unique(import_id, row_number)
);
create index on public."uploaded-leads"(campaign_id, user_id, lead_id);
alter table public."uploaded-leads" enable row level security;
revoke all on public."uploaded-leads", lead_store.imports from public, anon, authenticated;
grant select, update, delete on public."uploaded-leads" to service_role;
grant select on lead_store.imports to service_role;

-- Only this private routine can add columns. Values are bound as data; column
-- identifiers are quoted separately, including names with spaces or punctuation.
create function lead_store.write_import(p_campaign uuid, p_owner uuid, p_import uuid,
  p_fingerprint text, p_headers jsonb, p_rows jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  h record;
  k text;
  cols jsonb := '[]';
  identifiers text[] := '{}';
  expressions text[] := '{}';
  previous lead_store.imports%rowtype;
begin
  if not exists (select from public.campaigns where campaign_id=p_campaign and user_id=p_owner) then
    raise sqlstate 'PT404' using message='Campaign not found.';
  end if;
  -- Serialize schema changes, including simultaneous uploads with the same new header.
  perform pg_advisory_xact_lock(428193017);
  select * into previous from lead_store.imports where import_id=p_import;
  if found then
    if previous.campaign_id=p_campaign and previous.fingerprint=p_fingerprint then return; end if;
    raise sqlstate 'PT409' using message='Upload ID already used.';
  end if;
  for h in select value as label, ord, row_number() over (partition by value order by ord) as occurrence
      from jsonb_array_elements_text(p_headers) with ordinality as t(value,ord) order by ord
  loop
    k := h.label;
    if h.occurrence>1 or btrim(k)='' or octet_length(k)>63 or left(k,5)='csv__'
      or k=any(array['lead_id','user_id','campaign_id','import_id','row_number','lead_status','lead_verified',
                     'tableoid','ctid','xmin','xmax','cmin','cmax']) then
      k := 'csv__' || md5(jsonb_build_array(h.label,h.occurrence)::text);
    end if;
    if not exists (select from pg_attribute where attrelid='public."uploaded-leads"'::regclass
                    and attname=k and not attisdropped) then
      execute format('alter table public."uploaded-leads" add column %I text',k);
    end if;
    cols := cols || jsonb_build_array(jsonb_build_object('key',k,'label',h.label,'occurrence',h.occurrence));
    identifiers := array_append(identifiers,format('%I',k));
    expressions := array_append(expressions,format('item->>%s',h.ord-1));
  end loop;
  insert into lead_store.imports(import_id,campaign_id,fingerprint,columns)
    values(p_import,p_campaign,p_fingerprint,cols);
  execute format('insert into public."uploaded-leads"(campaign_id,user_id,import_id,row_number,%s)
    select $1,$2,$3,ord,%s from jsonb_array_elements($4) with ordinality as t(item,ord) order by ord',
    array_to_string(identifiers,','),array_to_string(expressions,','))
    using p_campaign,p_owner,p_import,p_rows;
exception when too_many_columns then
  raise sqlstate 'PT422' using message='The shared table has reached the PostgreSQL column limit.';
end $$;

create function public.upload_campaign_leads(p_campaign uuid,p_owner uuid,p_import uuid,
 p_fingerprint text,p_headers jsonb,p_rows jsonb) returns void
language sql security invoker set search_path='' as $$
  select lead_store.write_import(p_campaign,p_owner,p_import,p_fingerprint,p_headers,p_rows);
$$;

create function public.read_campaign_leads(p_campaign uuid,p_owner uuid,p_after bigint default 0)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare cols jsonb; items jsonb;
begin
  if not exists (select from public.campaigns where campaign_id=p_campaign and user_id=p_owner) then
    raise sqlstate 'PT404' using message='Campaign not found.';
  end if;
  select coalesce(jsonb_agg(col order by import_order,ord),'[]') into cols from (
    select distinct on (col->>'key') col,import_order,ord from lead_store.imports i
    cross join lateral jsonb_array_elements(i.columns) with ordinality as t(col,ord)
    where i.campaign_id=p_campaign order by col->>'key',import_order,ord
  ) first_use;
  select coalesce(jsonb_agg(jsonb_build_object('id',r.lead_id::text,'status',r.lead_status,
    'verified',r.lead_verified,'values',jsonb_strip_nulls(to_jsonb(r)-array['lead_id','user_id',
    'campaign_id','import_id','row_number','lead_status','lead_verified'])) order by r.lead_id),'[]')
    into items from (select * from public."uploaded-leads" where campaign_id=p_campaign
      and user_id=p_owner and lead_id>p_after order by lead_id limit 500) r;
  return jsonb_build_object('columns',cols,'rows',items);
end $$;

revoke all on function lead_store.write_import(uuid,uuid,uuid,text,jsonb,jsonb),
 public.upload_campaign_leads(uuid,uuid,uuid,text,jsonb,jsonb), public.read_campaign_leads(uuid,uuid,bigint)
 from public,anon,authenticated;
grant execute on function lead_store.write_import(uuid,uuid,uuid,text,jsonb,jsonb),
 public.upload_campaign_leads(uuid,uuid,uuid,text,jsonb,jsonb), public.read_campaign_leads(uuid,uuid,bigint)
 to service_role;

-- Retain the existing lead editor and bulk actions on persisted rows.
create function public.change_campaign_leads(p_campaign uuid,p_owner uuid,p_changes jsonb,p_delete jsonb)
returns void language plpgsql security invoker set search_path='' as $$
declare change jsonb; field record;
begin
  if not exists (select from public.campaigns where campaign_id=p_campaign and user_id=p_owner) then
    raise sqlstate 'PT404' using message='Campaign not found.';
  end if;
  delete from public."uploaded-leads" where campaign_id=p_campaign and user_id=p_owner
    and lead_id in (select value::bigint from jsonb_array_elements_text(p_delete));
  for change in select value from jsonb_array_elements(p_changes) loop
    if change ? 'status' or change ? 'verified' then
      update public."uploaded-leads" set lead_status=coalesce(change->>'status',lead_status),
        lead_verified=coalesce((change->>'verified')::boolean,lead_verified)
        where campaign_id=p_campaign and user_id=p_owner and lead_id=(change->>'id')::bigint;
    end if;
    for field in select key,value from jsonb_each_text(coalesce(change->'values','{}')) loop
      if not exists (select from lead_store.imports i, jsonb_array_elements(i.columns) c
        where i.campaign_id=p_campaign and c->>'key'=field.key) then
        raise sqlstate 'PT400' using message='Unknown CSV column.';
      end if;
      execute format('update public."uploaded-leads" set %I=$1 where campaign_id=$2 and user_id=$3 and lead_id=$4',field.key)
        using field.value,p_campaign,p_owner,(change->>'id')::bigint;
    end loop;
  end loop;
end $$;
revoke all on function public.change_campaign_leads(uuid,uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.change_campaign_leads(uuid,uuid,jsonb,jsonb) to service_role;
