# Commercial Inventory Core — reconstructed baseline notes

**Status:** Draft reconstructed bootstrap; not yet runtime-validated.

## What was produced

- `commercial_inventory_reconstructed_baseline.sql`
- One consolidated SQL file containing the currently observed 11 public core tables, their organization-scoped keys and foreign keys, observed checks, indexes, tenant authorization helpers, organization-creation RPC, stock adjustment and purchase RPCs, RLS policies, timestamp/barcode triggers, and role grants.

## Evidence used

1. Read-only catalog inspection of Supabase project `assvqqaktpvdchqnwvka` under the `Supabase` account connection.
2. Production migration history names and versions, including the missing baseline entries `commercial_inventory_foundation` and `commercial_inventory_workflows`.
3. Surviving repository SQL migrations:
   - `2026-11-16_suppliers_batches_restock.sql`
   - `2026-11-16_suppliers_contact_fields.sql`
   - `2026-11-18_stock_management.sql`
   - `2026-11-30_restrict_tenant_helper_function_execution.sql`

The old stock migration is single-tenant and does not match the current tenant-scoped production schema. It was used only as historical evidence, not copied as the target architecture.

## What this is not

- Not the original missing migration source.
- Not a migration to apply over the current live project.
- Not a reconstruction of the later Stock Audit & Reconciliation feature migration or its audit-specific tables/RPCs.
- Not yet proven to execute successfully on PostgreSQL/Supabase.

## Validation performed

Static checks confirmed:

- 11 `CREATE TABLE` definitions.
- RLS enabled on all 11 tables.
- Tenant policy generation covers the nine organization-owned business tables.
- A transaction wrapper is present.
- No `DROP TABLE`, `TRUNCATE`, or `DELETE FROM` statements are present.

These checks do **not** validate PostgreSQL syntax, function execution, policy behavior, or concurrency. This environment did not have `psql`, `postgres`, Docker, or a PostgreSQL SQL parser available. Therefore no local database execution test has been completed.

## Known follow-up validation requirements

1. Install/use a compatible Supabase CLI and create a disposable local project, or use an isolated disposable PostgreSQL database with Supabase Auth roles/schema/helpers stubbed appropriately.
2. Confirm the `extensions` schema exists and `pgcrypto` is available in the target local stack.
3. Apply this file only to that disposable empty database.
4. Verify all 11 tables, constraints, indexes, triggers, function signatures and RLS policies.
5. Test organization A cannot read or write organization B's records.
6. Test owner/admin/staff/viewer permissions for CRUD and membership operations.
7. Test stock adjustment idempotency, multi-item rollback, invalid payloads, and cross-tenant product/location rejection.
8. Test purchase idempotency and payload mismatch rejection; note that `record_purchase` records the purchase batch but does not update stock quantity.
9. Replace any incomplete stock audit test placeholders in the separate audit module before validating that module.

## Production safety

No production schema, data, migration history, grants, or other remote resources were changed during this reconstruction. The SQL artifact is not to be applied to the existing project. A fresh bootstrap and an in-place production migration are different operations.
