# Inventory Architecture Repair + Stock Audit & Reconciliation

Date: 2026-12-08

## Scope

Implemented locally only. No hosted Supabase migration, production data, schema, RLS policy, or remote resource was changed.

## Architecture and security changes

- Added `supabase/migrations/2026-12-07_stock_architecture_and_audits.sql`.
- Added organization ownership columns and non-null/composite foreign-key constraints for stock locations, balances, movements, and purchase batches. The migration stops before changing ownership when rows are null, mismatched, or duplicate.
- Added organization-scoped uniqueness for location names and purchase request idempotency.
- Replaced the old global-admin stock RPC path with organization-aware `apply_stock_adjustments` and `record_purchase` signatures. The obsolete 3-argument adjustment function and 11-argument purchase function are removed by the migration; callers must use the tenant-aware signatures.
- Enabled RLS on all tenant stock tables and added tenant-scoped policies. Authenticated users can read stock balances/movements, but direct balance and movement writes are revoked; writes must pass through the security-definer stock RPCs. The ownership-mapping ledger is also hidden from the authenticated API.
- Added `stock_audits` and `stock_audit_items` with organization/location/product composite relationships, status lifecycle, blind-counting support, variance storage, and audit reference uniqueness.
- Added `STOCK_OWNERSHIP_PREFLIGHT.sql`, an explicit mapping ledger requiring an approved organization and reason for every legacy row before the architecture migration can resume. No ownership is inferred.
- Removed authenticated table DML for audit tables; lifecycle writes run through security-definer RPCs with server-side transition checks. Blind item reads use `get_stock_audit_items`, which masks expected quantities for counters during counting.
- Added a request ledger with a composite primary key for concurrent adjustment deduplication and payload/reason mismatch rejection. Replayed reconciliation requests return their reconciliation movement records rather than an empty result. Purchase retries now reject a reused request ID with different details, preserving the prior purchase validation behavior.
- Zero-variance audits now complete without invoking an empty stock-adjustment array. Duplicate/unknown count products and malformed adjustment rows are rejected.

## Stock audit workflow

The new `Stock audits` section in `src/components/StockAuditSection.js` supports:

1. Create an audit for a tenant-owned location, optionally blind.
2. Save non-negative counts with request-level duplicate-submit protection.
3. Require every item to be counted before review.
4. Require owner/admin approval before reconciliation.
5. Reconcile through the canonical idempotent stock adjustment RPC.
6. Cancel audits only before approval/reconciliation, with an optional reason.

The UI hides both expected quantities and variances from blind counters during counting, labels uncounted variances as `Not counted`, and only offers cancellation in lifecycle states accepted by the RPC. Failed audit creation no longer clears the entered reference. `src/CommercialApp.js` adds the navigation entry without changing authentication or organization selection behavior. `src/App.css` adds responsive audit layout styles, including dark-mode-compatible theme variables.

## Verification

- The original implementation's local checks passed before this hardening patch: 4 test suites / 29 tests, production build, and `git diff --check`.
- The hardening patch has not yet been run through a fresh local build/test cycle. GitHub Actions status for the updated branch must be checked before merge.
- Added `supabase/tests/stock_audit_reconciliation.sql` as a pgTAP/disposable-database integration test contract covering authorization, blind counting, lifecycle transitions, zero variance, concurrency, rollback, and idempotency. It has **not been executed** because this checkout has no PostgreSQL/Supabase test runtime.
- SQL execution, RLS behavior, concurrent RPC behavior, and audit reconciliation were **not tested locally** because this checkout has no local PostgreSQL/Supabase CLI database available. The migration was not applied remotely.

## Remaining risks and exact next steps

- Run `STOCK_OWNERSHIP_PREFLIGHT.sql` first, have an owner approve and insert every mapping, then resume the architecture migration. If any row remains unmapped, it intentionally stops before constraints are finalized.
- The pgTAP file contains TODO integration assertions until seeded fixtures and authenticated roles are supplied; it is not evidence of passed SQL tests.
- The migration grant bug was corrected: revokes now target the new function signatures, and the obsolete purchase function is dropped before defining its replacement.
- Stock balance and movement table writes are now blocked for authenticated clients, preventing direct writes that bypass the canonical stock ledger.
- The blind-count variance display and invalid cancel button states were corrected.
- In that isolated database, exercise tenant cross-access denial, duplicate request replay, concurrent adjustments, audit lifecycle transitions, cancellation, and rollback/error paths before promotion.
- The legacy `AdminApp` stock/purchase components are inactive; they still contain old RPC call shapes and should not be mounted until they are migrated to the organization-aware API. The active route is `CommercialApp`.
- Camera/barcode and UI behavior remain outside this stock-only verification; no browser or hardware claims are made here.

This change is a local implementation and review candidate, not a claim that production is ready or that the hosted schema has been changed.
