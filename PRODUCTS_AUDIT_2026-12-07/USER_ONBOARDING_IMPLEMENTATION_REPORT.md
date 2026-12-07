# User and Organization Onboarding Report

**Date:** 2026-12-07  
**Scope:** Registration, authentication continuation, organization creation, and Business Setup routing for the active Commercial Inventory app.

## Architecture and flow

`src/CommercialApp.js` now supports:

1. Account registration with full name, email, password confirmation, terms acknowledgement, validation, loading, and email-verification messaging.
2. Existing password login and logout, with a registration entry point.
3. Membership-aware routing after authentication.
4. Atomic organization creation through `create_organization_with_owner`, which creates the organization and owner membership in one database transaction.
5. Automatic routing to Business Setup when an organization has not completed configuration.
6. Existing organization dashboard routing after setup completion.

The current membership model remains the source of truth. Existing memberships continue to load normally; no organization is created automatically during login or refresh.

## Database migrations

Two migrations are prepared and remain unapplied:

- `2026-12-07_user_onboarding.sql` adds optional organization contact fields and the authenticated owner-creation RPC. It revokes public/anonymous execution and grants execution only to authenticated users.
- `2026-12-07_organization_business_setup.sql` adds business type, completion status, capabilities, and setup RLS policies.

No production schema or data was modified. The onboarding RPC uses an explicit `auth.uid()` check and `security definer` only for the atomic insert transaction; execution is revoked from `public` and `anon`.

## Existing-user compatibility

- Existing organizations remain usable before either migration is applied.
- Existing users are never assigned an arbitrary business type.
- Existing memberships are preserved and reused.
- If setup columns are unavailable, the client falls back to the pre-setup organization query and displays an actionable migration message instead of failing the dashboard.
- Existing product, barcode, stock, supplier, purchase, dark-mode, and Phase 1 data-loading behavior remains in place.

## Tests and build

- `CI=true npm test -- --watchAll=false` — passed: 4 suites, 29 tests.
- `CI=true npm run build` — passed: production compilation completed successfully.
- `git diff --check` — passed.

## Limitations and next steps

- Supabase email verification behavior depends on the project’s Auth provider settings and redirect configuration; it was not tested against a live inbox.
- No separate invitation table exists in the inspected schema. Existing organization memberships remain supported, but a new invitation-token workflow was not invented.
- Organization creation and setup require both prepared migrations to be reviewed and applied in the intended non-production environment first, then promoted through the normal migration process.
- Live RLS, duplicate-email, organization-isolation, and cross-organization tests require an authenticated Supabase test environment. No hosted migration was applied by this implementation.
