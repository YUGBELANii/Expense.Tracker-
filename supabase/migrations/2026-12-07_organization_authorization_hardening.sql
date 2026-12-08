-- Authorization hardening for the organization and inventory API.
-- Review and apply through the normal migration process. This migration is
-- intentionally local-only and has not been applied to a hosted project.

-- ---------------------------------------------------------------------------
-- 0. Destructive-safety preflight
-- Never guess how to repair ownership. Abort before dependent hardening if
-- existing owner mappings are incomplete, duplicated, or stale.
-- ---------------------------------------------------------------------------
do $preflight$
declare
  v_inconsistent text;
begin
  select string_agg(o.id::text, ', ' order by o.id::text)
    into v_inconsistent
  from public.organizations o
  where not exists (
    select 1 from public.organization_members m
    where m.organization_id = o.id
      and m.role = 'owner'
      and m.user_id = o.owner_id
  )
  or (select count(*) from public.organization_members m
      where m.organization_id = o.id and m.role = 'owner') <> 1;

  if v_inconsistent is not null then
    raise exception 'Organization ownership preflight failed for organization(s): %', v_inconsistent
      using errcode = '23514',
            hint = 'Repair ownership mappings through an approved data-repair process, then rerun this migration. No automatic repair was performed.';
  end if;
end
$preflight$;

-- ---------------------------------------------------------------------------
-- 1. Client-facing table privileges
-- RLS remains the row-level tenant boundary. These grants remove anonymous
-- access and DDL-adjacent privileges while preserving the operations used by
-- the existing frontend. Writes that require stronger invariants use RPCs.
-- ---------------------------------------------------------------------------
revoke all on table public.brands,
  public.manufacturers,
  public.organization_members,
  public.organizations,
  public.product_shelf_batches,
  public.products,
  public.purchase_batches,
  public.stock_balances,
  public.stock_locations,
  public.stock_movements,
  public.suppliers
from anon;

revoke all on table public.brands,
  public.manufacturers,
  public.organization_members,
  public.organizations,
  public.product_shelf_batches,
  public.products,
  public.purchase_batches,
  public.stock_balances,
  public.stock_locations,
  public.stock_movements,
  public.suppliers
from authenticated;

-- Table-level REVOKE does not remove explicit column grants. Clear column
-- grants for these client roles before restoring workflow-specific grants.
do $columns$
declare
  v_column record;
begin
  for v_column in
    select table_schema, table_name,
           string_agg(format('%I', column_name), ', ' order by ordinal_position) as columns
    from information_schema.columns
    where table_schema = 'public'
      and table_name in ('brands','manufacturers','organization_members','organizations',
        'product_shelf_batches','products','purchase_batches','stock_balances',
        'stock_locations','stock_movements','suppliers')
    group by table_schema, table_name
  loop
    execute format('revoke all privileges (%s) on table %I.%I from anon, authenticated',
      v_column.columns, v_column.table_schema, v_column.table_name);
  end loop;
end
$columns$;

grant select, insert, update on table public.brands, public.manufacturers, public.suppliers to authenticated;
grant select, insert, update, delete on table public.products to authenticated;
grant select, insert, update on table public.product_shelf_batches to authenticated;
grant select on table public.purchase_batches, public.stock_balances, public.stock_movements to authenticated;
grant select, insert on table public.stock_locations to authenticated;
grant select on table public.organization_members to authenticated;
grant select on table public.organizations to authenticated;

-- Organization profile/setup updates may not change owner_id directly.
grant update (name, contact_email, contact_phone, address,
  business_type, business_setup_completed, capabilities)
on table public.organizations to authenticated;

-- Explicitly remove non-client privileges even if they are reintroduced by a
-- broad default grant in a future environment.
revoke references, trigger, truncate on table public.brands,
  public.manufacturers,
  public.organization_members,
  public.organizations,
  public.product_shelf_batches,
  public.products,
  public.purchase_batches,
  public.stock_balances,
  public.stock_locations,
  public.stock_movements,
  public.suppliers
from authenticated, anon;

-- ---------------------------------------------------------------------------
-- 2. Membership invariants
-- Direct membership DML is removed from the client role. Controlled functions
-- below are the only supported path for staff management and ownership change.
-- ---------------------------------------------------------------------------
revoke insert, update, delete on table public.organization_members from authenticated;

drop policy if exists org_members_insert on public.organization_members;
drop policy if exists org_members_update on public.organization_members;
drop policy if exists org_members_delete on public.organization_members;

create unique index if not exists organization_members_one_owner_uidx
  on public.organization_members (organization_id)
  where role = 'owner';

-- ---------------------------------------------------------------------------
-- 3. Owner/admin staff management
-- Admins may manage non-owner staff/viewer memberships. Owners may also assign
-- admin. Neither function can assign owner or change identity columns.
-- ---------------------------------------------------------------------------
create or replace function public.manage_organization_member(
  p_organization_id uuid,
  p_user_id uuid,
  p_role text
)
returns public.organization_members
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_org public.organizations;
  v_actor_role text;
  v_existing public.organization_members;
  v_result public.organization_members;
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  select o into v_org from public.organizations o
  where o.id = p_organization_id for update;
  if v_org.id is null then
    raise exception 'Organization not found' using errcode = 'P0002';
  end if;
  if p_role not in ('admin', 'staff', 'viewer') then
    raise exception 'Only admin, staff, or viewer roles can be assigned here' using errcode = '22023';
  end if;

  select m.role into v_actor_role
  from public.organization_members m
  where m.organization_id = p_organization_id
    and m.user_id = (select auth.uid())
  for update;
  if v_actor_role is null then
    raise exception 'Organization membership required' using errcode = '42501';
  end if;
  if v_actor_role not in ('owner', 'admin') then
    raise exception 'Owner or admin access required' using errcode = '42501';
  end if;
  if v_actor_role = 'admin' and p_role = 'admin' then
    raise exception 'Only the organization owner can assign admin role' using errcode = '42501';
  end if;
  if p_user_id = (select auth.uid()) then
    raise exception 'Self role changes are not allowed' using errcode = '42501';
  end if;

  select m into v_existing
  from public.organization_members m
  where m.organization_id = p_organization_id and m.user_id = p_user_id
  for update;
  if v_existing.role = 'owner' then
    raise exception 'Owner role requires ownership transfer' using errcode = '42501';
  end if;
  if v_actor_role = 'admin' and v_existing.role = 'admin' then
    raise exception 'Admins cannot modify another admin' using errcode = '42501';
  end if;

  if not exists (select 1 from auth.users u where u.id = p_user_id) then
    raise exception 'Target user does not exist' using errcode = 'P0002';
  end if;

  insert into public.organization_members(organization_id, user_id, role)
  values (p_organization_id, p_user_id, p_role)
  on conflict (organization_id, user_id) do update set role = excluded.role
  returning * into v_result;
  return v_result;
end;
$function$;

create or replace function public.remove_organization_member(
  p_organization_id uuid,
  p_user_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_org public.organizations;
  v_actor_role text;
  v_target_role text;
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  select o into v_org from public.organizations o
  where o.id = p_organization_id for update;
  if v_org.id is null then
    raise exception 'Organization not found' using errcode = 'P0002';
  end if;
  select role into v_actor_role from public.organization_members
  where organization_id = p_organization_id and user_id = (select auth.uid())
  for update;
  select role into v_target_role from public.organization_members
  where organization_id = p_organization_id and user_id = p_user_id
  for update;
  -- NULL must be rejected explicitly: NULL NOT IN (...) evaluates to NULL,
  -- which does not enter a PL/pgSQL IF branch.
  if v_actor_role is null
     or v_actor_role not in ('owner', 'admin') then
    raise exception 'Owner or admin access required' using errcode = '42501';
  end if;
  if v_target_role is null or v_target_role = 'owner' then
    raise exception 'The owner cannot be removed' using errcode = '42501';
  end if;
  if v_actor_role = 'admin' and v_target_role = 'admin' then
    raise exception 'Admins cannot remove another admin' using errcode = '42501';
  end if;
  delete from public.organization_members
  where organization_id = p_organization_id and user_id = p_user_id;
end;
$function$;

-- ---------------------------------------------------------------------------
-- 4. Atomic ownership transfer
-- ---------------------------------------------------------------------------
create or replace function public.transfer_organization_ownership(
  p_organization_id uuid,
  p_target_user_id uuid
)
returns public.organizations
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_org public.organizations;
  v_actor_role text;
  v_target_role text;
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  select o into v_org from public.organizations o
  where o.id = p_organization_id for update;
  if v_org.id is null then
    raise exception 'Organization not found' using errcode = 'P0002';
  end if;
  if v_org.owner_id <> (select auth.uid()) then
    raise exception 'Only the current owner can transfer ownership' using errcode = '42501';
  end if;
  select role into v_actor_role from public.organization_members
  where organization_id = p_organization_id and user_id = (select auth.uid())
  for update;
  if v_actor_role <> 'owner' then
    raise exception 'Current owner membership is required for transfer' using errcode = '42501';
  end if;
  if p_target_user_id = (select auth.uid()) then
    raise exception 'The target is already the owner' using errcode = '22023';
  end if;
  select role into v_target_role from public.organization_members
  where organization_id = p_organization_id and user_id = p_target_user_id for update;
  if v_target_role is null then
    raise exception 'Target user must already be an organization member' using errcode = 'P0002';
  end if;

  update public.organization_members set role = 'admin'
  where organization_id = p_organization_id and user_id = (select auth.uid());
  update public.organization_members set role = 'owner'
  where organization_id = p_organization_id and user_id = p_target_user_id;
  update public.organizations set owner_id = p_target_user_id
  where id = p_organization_id;
  select o into v_org from public.organizations o where o.id = p_organization_id;
  return v_org;
end;
$function$;

revoke all on function public.manage_organization_member(uuid, uuid, text) from public, anon;
revoke all on function public.remove_organization_member(uuid, uuid) from public, anon;
revoke all on function public.transfer_organization_ownership(uuid, uuid) from public, anon;
grant execute on function public.manage_organization_member(uuid, uuid, text) to authenticated;
grant execute on function public.remove_organization_member(uuid, uuid) to authenticated;
grant execute on function public.transfer_organization_ownership(uuid, uuid) to authenticated;

-- Existing helper functions are required by RLS; keep them authenticated-only
-- and pin their definer search path to the empty path.
alter function public.has_org_role(uuid, text[]) set search_path = '';
alter function public.is_org_member(uuid) set search_path = '';
alter function public.create_organization_with_owner(text, text, text, text) set search_path = '';
revoke all on function public.has_org_role(uuid, text[]) from public, anon;
revoke all on function public.is_org_member(uuid) from public, anon;
revoke all on function public.create_organization_with_owner(text, text, text, text) from public, anon;
grant execute on function public.has_org_role(uuid, text[]) to authenticated;
grant execute on function public.is_org_member(uuid) to authenticated;
grant execute on function public.create_organization_with_owner(text, text, text, text) to authenticated;

-- PostgREST RPCs retain authenticated execution and reject anonymous calls.
revoke all on function public.apply_stock_adjustments(uuid, uuid, jsonb, text) from public, anon;
grant execute on function public.apply_stock_adjustments(uuid, uuid, jsonb, text) to authenticated;
revoke all on function public.record_purchase(uuid, uuid, uuid, numeric, numeric, uuid, date, text, text, date, date, text) from public, anon;
grant execute on function public.record_purchase(uuid, uuid, uuid, numeric, numeric, uuid, date, text, text, date, date, text) to authenticated;

-- Trigger-only functions do not need client EXECUTE privileges. Revoking them
-- does not affect trigger execution by the table owner.
alter function public.reject_duplicate_product_barcode() set search_path = '';
alter function public.set_updated_at() set search_path = '';
revoke all on function public.reject_duplicate_product_barcode() from public, anon, authenticated;
revoke all on function public.set_updated_at() from public, anon, authenticated;
