create table public."email-sequence" (
  campaign_id uuid not null references public.campaigns(campaign_id) on delete cascade,
  user_id uuid not null,
  step_id text not null,
  variant_id text not null,
  subject_line text not null,
  email_body text not null,
  updated_at timestamptz not null default now(),
  primary key (campaign_id, step_id, variant_id)
);

alter table public."email-sequence" enable row level security;
revoke all on public."email-sequence" from public, anon, authenticated, service_role;
grant select, insert, update on public."email-sequence" to service_role;

create function public.save_email_draft(
  p_campaign uuid, p_owner uuid, p_step text, p_variant text,
  p_subject text, p_body text
) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare receipt jsonb;
begin
  insert into public."email-sequence" as draft
    (campaign_id,user_id,step_id,variant_id,subject_line,email_body)
  select c.campaign_id,c.user_id,p_step,p_variant,p_subject,p_body
    from public.campaigns c where c.campaign_id=p_campaign and c.user_id=p_owner
  on conflict (campaign_id,step_id,variant_id) do update
    set subject_line=excluded.subject_line, email_body=excluded.email_body, updated_at=now()
  returning jsonb_build_object('campaign_id',draft.campaign_id,'step_id',draft.step_id,
    'variant_id',draft.variant_id,'updated_at',draft.updated_at) into receipt;

  if receipt is null then
    raise sqlstate 'PT404' using message='Campaign not found for this guest.';
  end if;
  return receipt;
end $$;

revoke all on function public.save_email_draft(uuid,uuid,text,text,text,text)
  from public,anon,authenticated;
grant execute on function public.save_email_draft(uuid,uuid,text,text,text,text) to service_role;
