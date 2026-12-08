-- Read-only production preflight for the authorization hardening migration.
-- Run in Supabase SQL editor before applying the migration. Do not modify data.

-- 1. Organizations with zero/multiple/mismatched owner memberships.
select o.id,
       o.owner_id,
       count(m.user_id) filter (where m.role = 'owner') as owner_membership_count,
       array_agg(m.user_id) filter (where m.role = 'owner') as owner_membership_users
from public.organizations o
left join public.organization_members m on m.organization_id = o.id
group by o.id, o.owner_id
having count(m.user_id) filter (where m.role = 'owner') <> 1
    or not coalesce(bool_or(m.role = 'owner' and m.user_id = o.owner_id), false);

-- 2. Table-level grants explicitly assigned to client roles or PUBLIC.
select grantee, table_name, privilege_type
from information_schema.role_table_grants
where table_schema = 'public'
  and grantee in ('PUBLIC', 'anon', 'authenticated')
  and table_name in ('brands','manufacturers','organization_members','organizations',
    'product_shelf_batches','products','purchase_batches','stock_balances',
    'stock_locations','stock_movements','suppliers')
order by table_name, grantee, privilege_type;

-- 3. Column-level grants across all 11 audited tables.
-- This lists explicit grants visible through information_schema.
select grantee, table_name, column_name, privilege_type
from information_schema.column_privileges
where table_schema = 'public'
  and grantee in ('PUBLIC', 'anon', 'authenticated')
  and table_name in ('brands','manufacturers','organization_members','organizations',
    'product_shelf_batches','products','purchase_batches','stock_balances',
    'stock_locations','stock_movements','suppliers')
order by table_name, grantee, column_name, privilege_type;

-- 4. Effective column privileges for anon/authenticated.
-- has_column_privilege includes privileges inherited through PUBLIC and role membership.
select r.role_name,
       c.table_name,
       c.column_name,
       p.privilege_type,
       has_column_privilege(r.role_name,
         format('%I.%I', c.table_schema, c.table_name), c.column_name,
         p.privilege_type) as effective_privilege
from (values ('anon'), ('authenticated')) as r(role_name)
cross join information_schema.columns c
cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('REFERENCES')) as p(privilege_type)
where c.table_schema = 'public'
  and c.table_name in ('brands','manufacturers','organization_members','organizations',
    'product_shelf_batches','products','purchase_batches','stock_balances',
    'stock_locations','stock_movements','suppliers')
order by c.table_name, r.role_name, c.column_name, p.privilege_type;

-- 5. Function signatures, security mode, search path, and effective execution.
-- has_function_privilege for anon/authenticated includes PUBLIC inheritance.
-- The ACL expansion separately identifies grants made directly to PUBLIC (grantee OID 0).
select p.oid::regprocedure as function_signature,
       p.prosecdef as security_definer,
       p.proconfig as configuration,
       has_function_privilege('anon', p.oid, 'EXECUTE') as anon_effective_execute,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_effective_execute,
       coalesce(a.public_execute, false) as public_direct_execute
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
left join lateral (
  select bool_or(x.privilege_type = 'EXECUTE') as public_execute
  from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
  where x.grantee = 0
) a on true
where n.nspname = 'public'
  and p.proname in ('create_organization_with_owner','has_org_role','is_org_member',
    'manage_organization_member','remove_organization_member','transfer_organization_ownership',
    'apply_stock_adjustments','record_purchase','reject_duplicate_product_barcode','set_updated_at')
order by p.proname, p.oid::regprocedure::text;

-- 6. Trigger-only function usage.
select event_object_table, trigger_name, event_manipulation, action_statement
from information_schema.triggers
where event_object_schema = 'public'
  and (action_statement ilike '%reject_duplicate_product_barcode%'
       or action_statement ilike '%set_updated_at%')
order by event_object_table, trigger_name;
