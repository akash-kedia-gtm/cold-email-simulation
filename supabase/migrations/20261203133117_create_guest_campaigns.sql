create table public.campaigns (
  campaign_id uuid primary key,
  user_id uuid not null,
  name text not null default 'Untitled Campaign',
  type text not null check (type in ('Email Sequence', 'Automated Outreach')),
  status text not null default 'Draft',
  tags text[] not null,
  daily_limit integer not null check (daily_limit between 5 and 1000),
  track_opens boolean not null default true,
  track_clicks boolean not null default true,
  stop_on_reply boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index campaigns_user_created_idx on public.campaigns (user_id, created_at desc);
alter table public.campaigns enable row level security;
revoke all on public.campaigns from public, anon, authenticated, service_role;
grant select, insert on public.campaigns to service_role;
