# Inventory Architecture Repair + Stock Audit & Reconciliation

Date: 2026-12-08

## Scope

Implemented locally only. No hosted Supabase migration, production data, schema, RLS policy, or remote resource was changed.

## Architecture and security changes

- Added `supabase/migrations/2026-12-07_stock_architecture_and_audits.sql`.
- Added organization ownership columns and non-null/composite foreign-key constraints for stock locations, balances, movements, and purchase batches. The migration stops before changing ownership when rows are null, mismatched, or duplicate.
- Added organization-scoped uniqueness for location names and purchase request idempotency.
- Replaced the old global-admin stock RPC path with organization-aware `apply_stock_adjustments` and `record_purchase` signatures. The obsolete 3-argument adjustment function and 11-argument purchase function are removed by the migration; callers must use the tenant-aware signatures.
- Added tenant-scoped stock RLS policies and authenticated-only table/RPC grants.
- Added `stock_audits` and `stock_audit_items` with organization/location/product composite relationships, status lifecycle, blind-counting support, variance storage, and audit reference uniqueness.
- Added `STOCK_OWNERSHIP_PREFLIGHT.sql`, an explicit mapping ledger requiring an approved organization and reason for every legacy row before the architecture migration can resume. No ownership is inferred.
- Removed authenticated table DML for audit tables; lifecycle writes run through security-definer RPCs with server-side transition checks. Blind item reads use `get_stock_audit_items`, which masks expected quantities for counters during counting.
- Added a request ledger with a composite primary key for concurrent adjustment deduplication and payload mismatch rejection. Purchase retries now reject a reused request ID with different details, preserving the prior purchase validation behavior.
- Zero-variance audits now complete without invoking an empty stock-adjustment array. Duplicate/unknown count products and malformed adjustment rows are rejected.

## Stock audit workflow

The new `Stock audits` section in `src/components/StockAuditSection.js` supports:

1. Create an audit for a tenant-owned location, optionally blind.
2. Save non-negative counts with request-level duplicate-submit protection.
3. Require every item to be counted before review.
4. Require owner/admin approval before reconciliation.
5. Reconcile through the canonical idempotent stock adjustment RPC.
6. Cancel audits only before approval/reconciliation, with an optional reason.

The UI hides expected quantities during blind counting and keeps completed/cancelled audits read-only. `src/CommercialApp.js` adds the navigation entry without changing authentication or organization selection behavior. `src/App.css` adds responsive audit layout styles, including dark-mode-compatible theme variables.

## Verification

- `CI=true npm test -- --watchAll=false`: **passed** — 4 suites, 29 tests.
- `CI=true npm run build`: **passed** — production bundle compiled successfully.
- `git diff --check`: **passed**.
- Added `supabase/tests/stock_audit_reconciliation.sql` as a pgTAP/disposable-database integration test contract covering authorization, blind counting, lifecycle transitions, zero variance, concurrency, rollback, and idempotency. It has **not been executed** because this checkout has no PostgreSQL/Supabase test runtime.
- SQL execution, RLS behavior, concurrent RPC behavior, and audit reconciliation were **not tested locally** because this checkout has no local PostgreSQL/Supabase CLI database available. The migration was not applied remotely.

## Remaining risks and exact next steps

- Run `STOCK_OWNERSHIP_PREFLIGHT.sql` first, have an owner approve and insert every mapping, then resume the architecture migration. If any row remains unmapped, it intentionally stops before constraints are finalized.
- The pgTAP file contains TODO integration assertions until seeded fixtures and authenticated roles are supplied; it is not evidence of passed SQL tests.
- In that isolated database, exercise tenant cross-access denial, duplicate request replay, concurrent adjustments, audit lifecycle transitions, cancellation, and rollback/error paths before promotion.
- The legacy `AdminApp` stock/purchase components are inactive; they still contain old RPC call shapes and should not be mounted until they are migrated to the organization-aware API. The active route is `CommercialApp`.
- Camera/barcode and UI behavior remain outside this stock-only verification; no browser or hardware claims are made here.

This change is a local implementation and review candidate, not a claim that production is ready or that the hosted schema has been changed.
