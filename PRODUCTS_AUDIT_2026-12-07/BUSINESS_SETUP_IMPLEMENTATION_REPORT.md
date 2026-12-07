# Organization Business Setup — Phase 1 Report

**Date:** 2026-12-07  
**Scope:** Organization-level business type and configurable inventory capabilities for the active Commercial Inventory application.

## Architecture

- Added `src/businessSetup.js` as the single source of truth for the nine supported business types, stable identifiers, descriptions, capability labels, defaults, and capability normalization.
- Added a Business setup section to `src/CommercialApp.js`. Organization owners/admins select exactly one business type during setup, review defaults, customize capabilities, and save the configuration.
- Completed setup locks the business type from ordinary dropdown changes. Capability toggles remain available to authorized users.
- Existing organizations without setup data remain usable. The client first requests setup columns and falls back to the existing organization query if the migration has not been applied.
- Product CRUD, barcode behavior, authentication, organization membership loading, and existing Phase 1 data-loading behavior were preserved. No unsupported serial/batch/expiry/warranty persistence was invented in the product table.

## Business types and defaults

| Type | Default capability highlights |
| --- | --- |
| Grocery / General Store | Barcode, units, batch, expiry |
| Electronics | Barcode, units, serial numbers, warranty |
| Clothing / Readymades | Barcode, units, variants |
| Hardware / Building Materials | Barcode, units, variants |
| Pharmacy | Barcode, units, batch, expiry |
| Cosmetics | Barcode, units, batch, expiry, variants |
| Stationery / Books | Barcode, units, variants |
| Furniture | Barcode, units, warranty, variants |
| Other / Custom Retail | Barcode and units baseline |

Defaults are editable organization configuration, not hard-coded product restrictions.

## Database and RLS

`supabase/migrations/2026-12-07_organization_business_setup.sql` is prepared but was not applied to any database. It adds nullable/backward-compatible `organizations.business_type`, `organizations.business_setup_completed`, and `organizations.capabilities` JSONB columns, validates supported identifiers, grants authenticated access, and adds organization-member-scoped SELECT plus owner/admin-scoped UPDATE policies.

The migration must be reviewed and applied through the normal Supabase process. RLS and organization isolation were not live-tested because no authenticated Supabase session or production schema mutation was authorized. No service-role credential is used.

## Verification

- `CI=true npm test -- --watchAll=false` — passed: 4 suites, 29 tests.
- New tests cover stable business types, default capability examples, and capability normalization.
- `CI=true npm run build` — passed: production compilation completed successfully.
- `git diff --check` — passed.

## Known limitations and manual approval

- Capability toggles currently describe and prepare workflows; fields requiring new product or batch schema are not persisted until a separate approved migration is designed.
- The existing Commercial app currently mounts one organization membership. Multi-organization switching was not introduced.
- Live RLS authorization, organization isolation, and the migration against the hosted schema still require a controlled Supabase test environment.
- No commit, push, branch switch, reset, stash, production schema change, or production data change was performed.
