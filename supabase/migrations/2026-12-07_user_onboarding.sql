-- User and organization onboarding support. Review and apply through the normal
-- migration process; this file is intentionally not applied to production here.

alter table public.organizations
  add column if not exists contact_email text,
  add column if not exists contact_phone text,
  add column if not exists address text;

create or replace function public.create_organization_with_owner(
  p_name text,
  p_contact_email text default null,
  p_contact_phone text default null,
  p_address text default null
)
returns public.organizations
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_organization public.organizations;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_name is null or length(trim(p_name)) < 2 then
    raise exception 'Organization name must be at least 2 characters' using errcode = '22023';
  end if;

  insert into public.organizations(name, owner_id, contact_email, contact_phone, address)
  values (trim(p_name), v_user_id, nullif(trim(p_contact_email), ''), nullif(trim(p_contact_phone), ''), nullif(trim(p_address), ''))
  returning * into v_organization;

  insert into public.organization_members(organization_id, user_id, role)
  values (v_organization.id, v_user_id, 'owner');

  return v_organization;
end;
$$;

revoke all on function public.create_organization_with_owner(text, text, text, text) from public, anon;
grant execute on function public.create_organization_with_owner(text, text, text, text) to authenticated;
