-- Organization business setup. Review and apply through the normal migration process;
-- this file is intentionally not applied to production by the frontend change.

alter table public.organizations
  add column if not exists business_type text,
  add column if not exists business_setup_completed boolean not null default false,
  add column if not exists capabilities jsonb not null default '{}'::jsonb;

alter table public.organizations
  drop constraint if exists organizations_business_type_check;
alter table public.organizations
  add constraint organizations_business_type_check check (
    business_type is null or business_type in (
      'grocery', 'electronics', 'clothing', 'hardware', 'pharmacy',
      'cosmetics', 'stationery', 'furniture', 'custom'
    )
  );

grant select, update on public.organizations to authenticated;

alter table public.organizations enable row level security;

drop policy if exists organizations_business_setup_select on public.organizations;
create policy organizations_business_setup_select
  on public.organizations for select to authenticated
  using (exists (
    select 1 from public.organization_members m
    where m.organization_id = organizations.id and m.user_id = (select auth.uid())
  ));

drop policy if exists organizations_business_setup_update on public.organizations;
create policy organizations_business_setup_update
  on public.organizations for update to authenticated
  using (exists (
    select 1 from public.organization_members m
    where m.organization_id = organizations.id
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin')
  ))
  with check (
    exists (
      select 1 from public.organization_members m
      where m.organization_id = organizations.id
        and m.user_id = (select auth.uid())
        and m.role in ('owner', 'admin')
    )
    and (business_type is null or business_type in (
      'grocery', 'electronics', 'clothing', 'hardware', 'pharmacy',
      'cosmetics', 'stationery', 'furniture', 'custom'
    ))
  );
