# Deployed Schema Verification (READ-ONLY)

**Date:** 2026-12-07  
**Scope requested:** Linked Supabase project schema/metadata inspection (read-only).  
**Result:** **Remote access unavailable from this workspace; deployed inspection not executed.**

## Access check (no secrets exposed)

- `supabase/` directory exists but contains only `migrations/` (no `config.toml` found).
- No `.supabase/` project link metadata found.
- `supabase` CLI not installed/available on PATH.
- No safe, pre-authorized read-only DB connection tool/credentials were used. `.env`/environment secrets were not read or exposed.

Because of the above, no remote catalog queries or `SELECT` statements were executed against the linked Supabase project.

## What could NOT be verified (deployed)

The following requested items are **unverified** (remote unavailable):

1. Complete deployed definitions for `public.products`, `public.organizations`, `public.organization_members`, `public.stock_locations`, `public.stock_balances`, `public.stock_movements`, `public.purchase_batches`.
2. Deployed PK/FK/unique/check/nullability/default constraints for those tables.
3. Deployed function definitions/signatures for `has_org_role`, `is_org_member`, `create_organization_with_owner`, `apply_stock_adjustments`, `record_purchase`, `is_admin`.
4. Deployed RLS policies, table grants (anon/authenticated/PUBLIC), and function EXECUTE privileges.
5. Live data metadata counts (organizations, stock locations, balances, movements) and whether stock locations can be associated unambiguously to organizations via existing relationships.
6. Actual deployed RPC signatures in the linked project.

## Local evidence (repo only; not deployed truth)

### Local migration-defined schemas (stock/purchase)
- `2026-11-18_stock_management.sql` defines:
  - `stock_locations(id uuid PK, name text unique not null, is_system bool not null default false, created_at timestamptz default now())`
  - `stock_balances(product_id uuid FK products.id, location_id uuid FK stock_locations.id, quantity numeric not null default 0 check>=0, updated_at timestamptz, PK(product_id,location_id))`
  - `stock_movements(id uuid PK, product_id FK products.id, location_id FK stock_locations.id, movement_type check in ('opening','add','set','reconciliation'), quantity_delta numeric, quantity_before/after >=0, reason non-empty, request_id uuid null, created_at)`
  - Unique index `stock_movements(request_id,product_id,location_id)` WHERE request_id IS NOT NULL.
- `2026-11-16_suppliers_batches_restock.sql` defines `suppliers`, `purchase_batches`, `product_shelf_batches` (no `organization_id` on these in that migration).
- No local migration defines `public.products`, `public.organizations`, or `public.organization_members` table structure; `products.organization_id` is only implied (`2026-12-07_product_barcodes.sql` index).

### Local RPC definitions/signatures
- Defined in `2026-11-18_stock_management.sql`:
  - `apply_stock_adjustments(p_request_id uuid, p_adjustments jsonb, p_reason text)` (3 args)
  - `record_purchase(p_request_id uuid, p_product_id uuid, p_quantity numeric, p_buy_price numeric default null, p_supplier_id uuid default null, p_purchase_date date default current_date, p_invoice_no text default null, p_batch_number text default null, p_manufacturing_date date default null, p_expiry_date date default null, p_note text default null)` (11 args)
- Defined in `2026-11-16_suppliers_batches_restock.sql`: `is_admin()` (JWT metadata based).
- Defined in `2026-12-07_user_onboarding.sql`: `create_organization_with_owner(...)`.
- Referenced but NOT defined in repo migrations: `has_org_role(uuid,text[])`, `is_org_member(uuid)`.

### Local frontend call signatures
- Active app (`src/App.js` -> `src/CommercialApp.js`):
  - `rpc('record_purchase', {p_organization_id, p_request_id, ...})` (org-aware; 12-arg shape)
  - `rpc('apply_stock_adjustments', {p_organization_id, p_request_id, p_adjustments, p_reason})` (org-aware; 4-arg shape)
- Legacy components still in repo:
  - `src/admin/StockSection.js` calls `apply_stock_adjustments` with 3-arg shape (no org).
  - `src/admin/PurchasesSection.js` calls `record_purchase` with 11-arg shape (no org).

### Hardening migration grant/revoke signature references
- `2026-12-07_organization_authorization_hardening.sql` revokes/grants:
  - `apply_stock_adjustments(uuid, uuid, jsonb, text)` (4-arg)
  - `record_purchase(uuid, uuid, uuid, numeric, numeric, uuid, date, text, text, date, date, text)` (12-arg)
- It does **not** define these RPC bodies.

### Local RLS/grant evidence (stock)
- `2026-11-18_stock_management.sql`: stock tables RLS enabled; authenticated SELECT `using (true)`; admin insert/update via `public.is_admin()`; grants select/insert(/update for balances) to authenticated.
- `2026-12-07_organization_authorization_hardening.sql`: revokes broad privileges then grants stock_locations select/insert, stock_balances select, stock_movements select, purchase_batches select (no stock policy rewrite).

## Unresolved blockers (clear)

1. **Remote/deployed schema inaccessible**: cannot confirm deployed table definitions, constraints, RLS policies, grants, function bodies, or live counts.
2. **Missing canonical tenant schema in repo**: `products.organization_id`, `organizations`, `organization_members` structure and `has_org_role`/`is_org_member` definitions are not present locally.
3. **RPC signature/source-of-truth conflict**: local defined RPCs (3/11-arg) != hardening grants/CommercialApp calls (4/12-arg). Deployed signature unknown.
4. **Stock location tenant ownership unknown**: `stock_locations` has no org_id in local schema and global unique name; cannot determine from repo whether existing deployed locations can be unambiguously mapped to organizations.
5. **Tenant isolation for stock not proven**: local policies are global (`using (true)` reads, `is_admin()` writes); deployed policies may differ but are unverified.
6. **Safe Phase 1 migration still blocked** without deployed metadata + org/location mapping rule + canonical RPC definitions.

## Read-only compliance

- No INSERT/UPDATE/DELETE/ALTER/CREATE/DROP/TRUNCATE/migration commands executed.
- No secrets/passwords/tokens/env vars exposed.
- No local source files modified; no DB modified.
- No customer/supplier/product personal/business records queried or reported.
