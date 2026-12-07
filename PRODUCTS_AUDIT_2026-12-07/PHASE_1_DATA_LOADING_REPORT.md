# Phase 1: Data Loading Report

**Date:** 2026-12-07  
**Scope:** Resource-specific fetching in `src/AdminApp.js`. Pagination and UI redesign were not started.

## Summary

Replaced the broad `loadAll()` fan-out with section-aware resource loaders. Matching concurrent reads share an in-flight promise, and per-resource request versions prevent superseded responses from updating state. Successful results are cached for the current authenticated session so revisiting a section does not repeat reads; force refreshes and mutations invalidate the affected cache entries. Delivery records and payments use month-specific request keys while sharing a resource version across months, so navigating between months cannot let an older response replace the current month. History requests also use a request version and check the current admin authorization state.

Product, supplier, manufacturer, stock, and delivery mutation paths now refresh only the data they affect. Existing Supabase queries, admin authorization checks, and RLS-based organization isolation remain in place. State is updated only for the resources that were loaded, reducing unrelated component work.

## Modified files

- `src/AdminApp.js` — Split loading by resource and section; added in-flight deduplication, stale-response guards, and targeted post-mutation refreshes.
- `src/admin/SuppliersSection.js` — Added distinct supplier and product refresh callbacks so supplier edits do not reload products and product supplier assignments do not reload reference tables.
- `PRODUCTS_AUDIT_2026-12-07/PHASE_1_DATA_LOADING_REPORT.md` — This report.

Pre-existing changes to `src/LedgerApp.js` were preserved and not modified.

## Request impact

Previously, an admin `loadAll()` issued up to nine reads: four delivery queries, products, shelf batches, manufacturers, brands, and suppliers. It was invoked on entry regardless of section and reused after unrelated mutations.

The new section entry paths issue only the needed queries:

| Admin section/action | Reads now |
|---|---:|
| Products entry or product save/edit/delete | 4 (products plus three reference lists); mutation refreshes 1 products read |
| Stock entry or stock mutation | 1 products read on first entry/refresh; cached on revisit |
| Supplier entry | 4; supplier CRUD refreshes 1 suppliers read; product supplier assignment refreshes 1 products read |
| Purchases entry | 4; completed purchase refreshes 1 products read |
| Restock entry or product setting mutation | 4 on first entry; 1 products read after mutation |
| Partners entry / partner mutation | 1 partners read |
| Salary entry | 4 delivery reads; changing month reuses partners/settings and fetches that month's records/payments |
| Payments entry / payment mutation | 2 reads (partners and month payments); mutation refreshes month payments only |
| History entry / partner selection | 1 partners read on entry plus 2 history reads for the selected partner |
| Delivery rate save | 1 settings read |
| Manufacturer entry/save | 1 manufacturers read |
| Shelf life entry/save | 1 products read plus 1 shelf-batches read on entry; shelf save refreshes 1 |

After a resource is loaded, navigating away and back reuses its successful result without a Supabase read. Manual refresh, successful relevant mutations, and authentication token changes invalidate or clear the applicable cache. Compared with the former nine-read refresh, product and stock actions avoid all unrelated delivery/shelf reads; payments and partners sections no longer fetch salary data they do not render. Concurrent duplicate requests for the same resource/query are shared. Counts above describe query calls, not measured network traffic; no live Supabase session was available for runtime instrumentation.

## Verification

- `git diff --check` — passed.
- `CI=true npm test -- --watchAll=false` — **failed**, with 1 suite failed and 1 passed; 23 tests passed and 1 failed. The failure is the existing `src/App.test.js` assertion at line 7: it expects one “Admin Panel” link, while the UI renders two. The audit recorded this same failure before Phase 1; the test and `src/LedgerApp.js` were left unchanged.
- `npm run build` — **passed** (`Compiled successfully.`).
- Review performed against all ten requested checks. Results and fixes are recorded below.

## Remaining risks / limits

- Supabase request behavior was not exercised against a live authenticated organization; resource and race behavior was checked by code review and build, not integration tests.
- Existing missing-table fallbacks for manufacturers, brands, and suppliers remain, so those failures still appear as empty reference lists as before.
- Product reads still use `select('*')` without pagination. This phase deliberately did not change payload shape, pagination, or product table rendering.
- Purchase history fetch behavior in child modules and cross-section caching are outside this phase.

## Review findings recorded before fixes (2026-12-07)

1. **Section revisit repeats reads.** In-flight work is deduplicated, but completed resources are not cached. Navigating Products → Stock → Products issues duplicate product reads even though the product state is already loaded.
2. **Reference read failures erase valid state.** `loadProductReferences` converts each failed query to `[]` and then applies the combined result, replacing a previously loaded manufacturers, brands, or suppliers list with an empty array.
3. **Product deletion can be overwritten by an older response.** Delete only filters local state. A products request already in flight can later apply its pre-delete result.
4. **Unmount cleanup is missing.** Resource and history requests have authorization/staleness checks, but no component-unmount invalidation; a completion can still call a state setter after AdminApp unmounts.
5. **Manufacturer requests have separate deduplication keys.** `loadProductReferences` and `loadManufacturers` can issue the same manufacturers query concurrently under different keys during fast section navigation.

These findings were documented before the corrective edits below.

## Review verification and resolutions

| Check | Result |
|---|---|
| Initial load fetches active-section resources | Passed by code review: each section now requests only its required product, reference, delivery, or history resources. |
| Section changes avoid repeated reads | Fixed: successful results are cached per query and reused on section revisit; explicit refresh and mutations force reloads. |
| Concurrent identical reads deduplicate | Passed by code review: loaders share the in-flight promise for a query key. Manufacturer reads now use one shared key across manufacturer and product-reference loading. |
| Failed reads preserve valid data | Fixed: resource arrays are applied only after their individual query succeeds; failures leave prior state intact and are retried on later load. |
| Stale responses cannot overwrite newer state | Fixed: requests use resource versions; cached month selection also advances the shared resource version; forced mutations supersede older in-flight product reads. |
| Product create/edit/delete refresh correctly | Passed by code review: successful create, edit, and delete invalidate and reload products; delete also filters the deleted row immediately while refreshing. |
| Supplier changes refresh dependent data | Passed by code review: supplier CRUD refreshes suppliers; preferred supplier assignment refreshes products. Other sections reuse the updated supplier cache. |
| Brand/manufacturer changes stay current | Passed by code review: manufacturer save refreshes manufacturers, brand creation reloads brands, and bulk brand assignment reloads products and reference resources. |
| Unmount/request cleanup is safe | Fixed: unmount invalidates request/history versions, clears in-flight/cache maps, and async completion paths check the mounted flag before state updates. |
| Authentication and organization isolation | Preserved by code review: the existing `allowed` admin gate is unchanged; session token changes clear cache and invalidate old responses; no organization filters or RLS policies were changed. |

The review was static because no authenticated Supabase runtime was available. The existing app test failure remains the unrelated duplicate “Admin Panel” link assertion described above.
