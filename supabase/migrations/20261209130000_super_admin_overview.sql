-- Global Super Admin access and read-only platform overview for VyapiOne.
-- This migration is intentionally committed for review; it is NOT applied to production here.

create table if not exists public.super_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.super_admins enable row level security;
revoke all on table public.super_admins from anon, authenticated;

-- Bootstrap only the explicitly designated, existing account.
insert into public.super_admins (user_id)
select id
from auth.users
where lower(email) = lower('yugbelani984@gmail.com')
on conflict (user_id) do nothing;

create or replace function public.get_super_admin_overview()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  result jsonb;
begin
  if not exists (
    select 1 from public.super_admins sa
    where sa.user_id = (select auth.uid())
  ) then
    raise exception 'Super Admin access required' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'organizations', (select count(*) from public.organizations),
    'businesses', (select count(*) from public.organizations where business_type is not null),
    'users', (select count(*) from auth.users),
    'memberships', (select count(*) from public.organization_members),
    'new_users_30d', (select count(*) from auth.users where created_at >= now() - interval '30 days'),
    'new_organizations_30d', (select count(*) from public.organizations where created_at >= now() - interval '30 days'),
    'recent_users', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', recent.id,
        'email', recent.email,
        'created_at', recent.created_at
      ) order by recent.created_at desc)
      from (
        select id, email, created_at
        from auth.users
        order by created_at desc
        limit 10
      ) recent
    ), '[]'::jsonb),
    'recent_organizations', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', recent.id,
        'name', recent.name,
        'business_type', recent.business_type,
        'created_at', recent.created_at
      ) order by recent.created_at desc)
      from (
        select id, name, business_type, created_at
        from public.organizations
        order by created_at desc
        limit 10
      ) recent
    ), '[]'::jsonb)
  ) into result;

  return result;
end;
$$;

revoke all on function public.get_super_admin_overview() from public, anon;
grant execute on function public.get_super_admin_overview() to authenticated;
