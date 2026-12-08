-- Run this script before 2026-12-07_stock_architecture_and_audits.sql.
-- It creates an auditable mapping ledger; it never guesses ownership.
-- Supply one explicit row per legacy stock row, then rerun the report queries.

create table if not exists public.stock_ownership_mappings (
  mapping_id bigint generated always as identity primary key,
  source_table text not null check (source_table in ('stock_locations','stock_balances','stock_movements','purchase_batches')),
  source_id uuid not null,
  source_location_id uuid,
  organization_id uuid not null references public.organizations(id),
  mapped_by uuid not null references auth.users(id),
  mapping_reason text not null check (length(trim(mapping_reason)) > 0),
  mapped_at timestamptz not null default now(),
  check (source_table <> 'stock_balances' or source_location_id is not null)
);
create unique index if not exists stock_ownership_mappings_source_uidx
  on public.stock_ownership_mappings(source_table, source_id, coalesce(source_location_id, '00000000-0000-0000-0000-000000000000'::uuid));

-- This is an operator-controlled migration ledger, not an application table.
-- Keep it out of the authenticated API; use the SQL editor/service role to
-- record owner-approved mappings.
alter table public.stock_ownership_mappings enable row level security;
revoke all on public.stock_ownership_mappings from public, anon, authenticated;

-- Review unresolved rows. Do not replace these queries with an automatic
-- organization selection. Insert mappings only after an owner has approved
-- the evidence and reason for each row.
select 'stock_locations' as source_table, id as source_id, name
from public.stock_locations where organization_id is null;
select 'stock_balances' as source_table, product_id as source_id, location_id as source_location_id
from public.stock_balances where organization_id is null;
select 'stock_movements' as source_table, id as source_id, product_id, location_id
from public.stock_movements where organization_id is null;
select 'purchase_batches' as source_table, id as source_id, product_id, supplier_id
from public.purchase_batches where organization_id is null;

-- After mapping, verify completeness before running the architecture migration.
select source_table, count(*) as mappings
from public.stock_ownership_mappings
group by source_table
order by source_table;
