# Supabase Authorization Security Hardening Report

**Date:** 2026-12-07  
**Scope:** Local, reviewable authorization and database-permission hardening. No hosted Supabase project was modified.

## Inspection findings

The connected project was inspected read-only (`assvqqaktpvdchqnwvka`, Commercial Inventory Core). It has two organization rows and RLS enabled on the inspected tenant tables. The audit findings were reproducible:

- `anon` and `authenticated` had broad table privileges, including `REFERENCES`, `TRIGGER`, and `TRUNCATE`, across the 11 audited tables.
- `anon` also had ordinary CRUD privileges, although no frontend workflow needs anonymous inventory access.
- `org_members_insert` allowed an owner role when the caller was an organization owner, but also allowed `has_org_role(..., ['owner','admin'])`, so an admin could insert an owner membership.
- `org_members_update` allowed owner/admin callers to update a membership without immutable `organization_id` or `user_id` checks.
- `organizations.org_update_admins` allowed owner/admin updates at the RLS level; the existing table grant did not exclude `owner_id`.
- Existing `create_organization_with_owner`, `has_org_role`, and `is_org_member` functions were SECURITY DEFINER with an empty search path and authenticated-only execution in the inspected remote project.
- A read-only consistency query found one of the two organizations has no matching `owner` membership for its `organizations.owner_id`. The migration does not silently rewrite that data; ownership transfer should be tested after a separately approved data-repair decision.

The frontend currently uses the onboarding RPC for organization creation, direct organization updates for business setup, product CRUD, supplier CRUD/archiving, and stock/purchase RPCs. No active frontend member-management or ownership-transfer UI was found.

## Local implementation

Added migration:

`supabase/migrations/2026-12-07_organization_authorization_hardening.sql`

It is not applied remotely.

Added read-only deployment diagnostic:

`PRODUCTS_AUDIT_2026-12-07/AUTHORIZATION_PREFLIGHT.sql`

### Table privileges

- Revokes all anonymous access from the 11 private inventory/organization tables.
- Removes broad authenticated grants before adding only workflow-specific privileges.
- Removes `REFERENCES`, `TRIGGER`, and `TRUNCATE` from client roles.
- Keeps product CRUD required by the existing product editor.
- Keeps supplier/brand/manufacturer create/update operations and required reads.
- Keeps stock-location creation and read-only access to RPC-managed stock/purchase tables.
- Allows organization profile/setup updates only on non-owner columns; `owner_id` is excluded.

### Membership authorization

- Removes direct authenticated INSERT/UPDATE/DELETE privileges from `organization_members`.
- Removes the direct insert/update/delete policies used by those paths.
- Adds a partial unique index enforcing at most one owner membership per organization.
- Adds controlled RPCs for non-owner staff management and removal.
- Admins cannot assign admin or owner, modify another admin, or change their own role.
- Owner assignment is unavailable through staff management.

### Ownership transfer

`transfer_organization_ownership` is an authenticated-only SECURITY DEFINER RPC with an empty search path. It locks the organization, verifies the caller is the current `owner_id`, requires the target to already be a member, demotes the previous owner to admin, promotes the target to owner, and updates `organizations.owner_id` in one transaction.

### Existing SECURITY DEFINER functions

The migration preserves onboarding and RLS helpers, pins their search path to empty, revokes `PUBLIC`/`anon` execution, and grants execution only to `authenticated`. It does not remove any helper used by existing RLS policies.

## Auth setting

Leaked-password protection is an Auth provider setting and is not changed by SQL or frontend code. Enable it in Supabase Dashboard under Authentication settings after reviewing the effect on signup and password-reset attempts. Existing users may see password rejection if their password appears in the compromised-password corpus; the UI should surface the Auth error without revealing credentials.

## Verification and limitations

- Read-only remote inspection confirmed the current grant, policy, function, and organization-count findings.
- No migration was applied to the hosted project.
- `git diff --check` — passed. Existing tests passed: 4 suites, 29 tests. Production build passed. The SQL migration itself was not executed against a database.
- Live cross-organization, owner-transfer, and non-owner authorization tests require a disposable authenticated Supabase environment. Do not use production for those tests.
- The new controlled RPCs have no frontend member-management UI yet; existing frontend workflows remain unchanged.
- Supabase Advisors still reports leaked-password protection disabled and flags the three intentionally callable SECURITY DEFINER helpers. The helpers are required by current RLS policies, so they remain authenticated-only; leaked-password protection must be enabled in Dashboard Auth settings.

## Revision findings and corrections

1. **Concurrency:** `manage_organization_member`, `remove_organization_member`, and `transfer_organization_ownership` now lock the organization row first, validate its existence, then lock/recheck the actor and target membership rows. All three use the same organization → membership lock order. The migration keeps locks until the surrounding transaction completes.
2. **Owner preflight:** A transaction-aborting preflight now runs before privilege changes or index creation. It detects zero owner memberships, multiple owner memberships, and `owner_id` mismatches, then raises an actionable error without repairing data. The partial unique index remains an at-most-one constraint; it does not by itself enforce `owner_id` matching.
3. **Column privileges:** The migration dynamically revokes explicit column grants for `anon` and `authenticated` across the audited tables before restoring workflow-specific grants. `owner_id` is not included in organization update grants, and membership identity/role columns are not directly writable. `AUTHORIZATION_PREFLIGHT.sql` records the catalog queries needed to verify effective privileges.
4. **Remaining RPCs:** `apply_stock_adjustments` and `record_purchase` remain authenticated-only RPCs and retain their internal organization-role checks. `reject_duplicate_product_barcode` and `set_updated_at` are confirmed trigger-only; direct client EXECUTE is revoked without removing their triggers.

## Testing status

- Frontend tests: **PASS**, 4 suites / 29 tests.
- Production build: **PASS**.
- `git diff --check`: **PASS**.
- Remote inspection: **READ-ONLY PASS** for current policies, grants, function definitions, triggers, column privileges, and owner consistency.
- SQL migration execution: **NOT TESTED**; intentionally not applied to hosted production.
- PostgreSQL authorization tests: **NOT TESTED**; require a disposable local Supabase/PostgreSQL environment.
- Concurrency tests with separate sessions: **NOT TESTED**; no disposable database environment was available.

## Production preflight requirements

Run `AUTHORIZATION_PREFLIGHT.sql` first. The current hosted project has one inconsistent organization owner mapping, so the hardening migration is expected to abort safely until an owner-mapping repair is separately approved. Do not bypass the preflight or add automatic repair to this migration. After a clean preflight in an isolated environment, test onboarding, product/supplier workflows, stock/purchase RPCs, member management, ownership transfer, and concurrent operations before promotion.
