# Products Performance and UI Audit (READ-ONLY)

**Date:** 2026-12-07  
**Repository:** `expense-tracker` (`/home/yug/Important Projects/expense-tracker`)  
**Audit mode:** Static code inspection + safe command execution (tests/build). No source/config/data changes.

## 1. Executive Summary

The product-management surface is split across the public Stock Ledger (`LedgerApp`) and several Admin sections (`AdminApp` products section plus Stock/Suppliers/Purchases/Price Comparison/Restock/Invoice Reconciliation). The main confirmed performance risk is **full-dataset loading and repeated full reloads**: Admin loads all products (`select('*')`) and also reloads delivery, settings, manufacturers, brands, suppliers, and shelf batches on the same `loadAll()` path (`src/AdminApp.js:266-350`). Product CRUD/save/delete triggers `loadAll()` again (`src/AdminApp.js:493`, `src/AdminApp.js:521`), so product actions pay for unrelated data fetches.

The Products admin UI has functional validation and basic states, but it is a large monolithic screen (all state in `AdminApp`) with no pagination/virtualization for the products table (`src/AdminApp.js:1450-1529`). This is acceptable at small sizes but becomes a rendering and memory risk as product count grows.

Confirmed reliability issues outside the main product screen but in product-related code: `BrandBasedSearch` / `useProductSearch` are broken by import/export mismatch (`src/components/BrandBasedSearch.js:3`, `src/hooks/useProductSearch.js:3-5`) and appear unused. `App.test.js` fails because the UI now contains two "Admin Panel" links (`src/App.test.js:7`, `src/App.js` layout produces header + sidebar link). Production build passes.

No fixes were implemented. Existing uncommitted change in `src/LedgerApp.js` was preserved (observed in `git status` before audit).

## 2. Architecture and Component Dependency Overview

### Routing / layout
- `src/index.js:7-12` mounts `App` in React strict mode.
- `src/App.js:11-19` routes `/`, `/delivery` to `LedgerApp`; `/admin/:section` to `AdminApp`; wraps all routes in `AppLayout`.
- `src/components/AppLayout.js:25-39` defines admin nav including `Products` (`/admin/products`) and product-adjacent sections (`Stock`, `Suppliers`, `Purchases`, `Price Comparison`, `Restock`, `Manufacturer Assigner`, `Shelf Life`).

### Product module ownership (actual)
- **Admin Products page (primary product CRUD UI):** `src/AdminApp.js:1129-1537` (`section === 'products'`). Uses local state in `AdminApp` (`products`, `productSearch`, `productCategory`, `productForm`, brands, suppliers) (`src/AdminApp.js:185-220`).
- **Public product read/search/detail view:** `src/LedgerApp.js:46-489` loads products and displays searchable ledger table + product detail dialog.
- **Stock management (uses products):** `src/admin/StockSection.js:26` receives `products` and `onChanged`.
- **Suppliers (product preferred-supplier assignment):** `src/admin/SuppliersSection.js:38-352`.
- **Purchases (product purchase records):** `src/admin/PurchasesSection.js:27-331`.
- **Price comparison / invoice reconciliation:** `src/admin/PriceComparisonSection.js:13-165`, `src/admin/InvoiceReconciliation.js:89-261`.
- **Restock planner:** `src/admin/RestockSection.js:24-492`, logic in `src/services/restock.js`.
- **Potentially dead/broken product search components:** `src/components/BrandBasedSearch.js`, `src/hooks/useProductSearch.js`, `src/Path-to-supabase.js`.

### Data/service layer
- `src/lib/supabase.js:4-7` creates a Supabase client from window/global config values (values not reproduced in this report).
- Most modules query Supabase directly; no centralized product repository/cache layer.

## 3. Product Data Flow

### Admin (Products + related)
1. Auth/session bootstrap (`src/AdminApp.js:227-246`).
2. `loadAll()` fetches in parallel: delivery partners, delivery settings, delivery records for selected month, delivery payments for selected month, and **all products** (`select('*').order('name')`) (`src/AdminApp.js:284-307`).
3. After those complete, it sequentially loads shelf batches (`loadShelfBatches()`), manufacturers, brands, suppliers (`src/AdminApp.js:318-337`). Failures for manufacturers/brands/suppliers are swallowed to empty arrays.
4. Products are stored in `AdminApp` state and passed down to Stock/Suppliers/Purchases/PriceComparison/Restock sections (`src/AdminApp.js:2008-2040`).
5. Product save/delete calls Supabase then `loadAll()` (`src/AdminApp.js:476-498`, `501-522`).
6. Product form is local state; filtering is client-side `useMemo` over full `products` (`src/AdminApp.js:532-550`).

### Public ledger
1. `refresh()` loads products with selected columns and nested brand/manufacturer join (`src/LedgerApp.js:81-123`).
2. Search is client-side filter over loaded products (`src/LedgerApp.js:156-163`).
3. Selecting a row opens dialog; detail uses already-loaded nested brand/manufacturer data (`src/LedgerApp.js:128-154`, `648-703`).

### Product-adjacent admin sections
- **Purchases:** loads full `purchase_batches` history by paging through all rows (`src/admin/PurchasesSection.js:65-78`); saves via `rpc('record_purchase')` then reloads batches and calls `onChanged` (`src/admin/PurchasesSection.js:142-152`).
- **Price Comparison:** loads full `purchase_batches` history by paging (`src/admin/PriceComparisonSection.js:24-39`); computes latest price per product/supplier in memory.
- **Restock:** loads purchase batches for low/out products in 200-id chunks and pages 1000 rows (`src/admin/RestockSection.js:60-79`); computes recommendations via `src/services/restock.js`.
- **Stock:** loads locations/balances/movements (limit 100) and applies adjustments via RPC (`src/admin/StockSection.js:57-75`, `160-181`, `205-224`).

## 4. Performance Findings

### P-001 (High) — Admin `loadAll()` is a broad "reload everything" fan-out used for product actions
- **Affected:** `src/AdminApp.js:266-350`, `src/AdminApp.js:493`, `src/AdminApp.js:521`, `src/AdminApp.js:1109-1118`, `src/AdminApp.js:2008-2040`.
- **Evidence:** `loadAll()` fetches partners/settings/delivery records/payments/products in parallel, then shelf batches, manufacturers, brands, suppliers. Product save/delete and manual Refresh call `loadAll()`. Child sections (`StockSection`, `SuppliersSection`, `PurchasesSection`, `RestockSection`) also receive `onChanged={loadAll}`.
- **Why problem:** A product edit/delete or a stock adjustment can trigger unrelated month delivery queries and shelf-batch queries. This increases latency, Supabase load, and UI staleness windows.
- **User impact:** Slower saves/refreshes, more spinner/flash churn, avoidable network usage on slow/mobile connections.
- **Recommendation:** Split data loading by domain (products/brands/suppliers/manufacturers vs delivery vs shelf batches). Add targeted refresh callbacks (`reloadProducts`, `reloadSuppliers`, etc.) and only refetch affected resources.
- **Complexity:** Medium.

### P-002 (High) — Products are loaded as full table (`select('*')`) with no pagination
- **Affected:** `src/AdminApp.js:305-313` (admin), `src/LedgerApp.js:88-113` (public ledger selects many columns + nested relation).
- **Evidence:** Admin uses `sb.from('products').select('*').order('name')` and stores full array. Public ledger selects many columns and nested `brands(...manufacturers(...))` for all products.
- **Why problem:** Data transfer/render cost grows linearly with catalog size; includes columns not needed for list views.
- **User impact:** Slow initial load and high memory on large catalogs/mobile devices.
- **Recommendation:** Paginate/infinite-load product lists; select only columns needed by each view; fetch detail joins on demand (dialog open) for public ledger.
- **Complexity:** Medium.

### P-003 (High) — Admin product list renders all filtered rows with no windowing
- **Affected:** `src/AdminApp.js:532-550`, `src/AdminApp.js:1450-1529`.
- **Evidence:** `filteredProducts.map(...)` renders a `<tr>` for every match; no pagination, virtualization, or row limit.
- **Why problem:** React reconciliation and DOM node count scale with row count; each row renders many cells.
- **User impact:** UI lag when typing search/filter and during re-renders on large datasets.
- **Recommendation:** Add pagination (e.g. 25/50/100), or windowed table rendering; keep totals based on aggregate query not row rendering.
- **Complexity:** Medium.

### P-004 (Medium) — Full AdminApp state causes broad re-render surface
- **Affected:** `src/AdminApp.js:141-224` (many state atoms in one component), products section at `1129-1537`, other sections in same file.
- **Evidence:** One component owns delivery, product, manufacturer, shelf-life, restock-related state. Typing in product search (`setProductSearch`) re-renders AdminApp.
- **Why problem:** Even with `useMemo` for filtered products, unrelated UI/handlers are re-evaluated; risk increases as component grows.
- **User impact:** Input latency and sluggishness on lower-end devices as data grows.
- **Recommendation:** Split AdminApp into route-level containers with isolated state; memoize row components where beneficial; move product CRUD into a dedicated component/module.
- **Complexity:** High (refactor) / Medium (incremental extraction).

### P-005 (Medium) — Repeated client-side filtering/sorting work without debounce
- **Affected:** `src/AdminApp.js:532-550`, `src/LedgerApp.js:156-163`, `src/admin/SuppliersSection.js:124-134`, `src/admin/StockSection.js:93-101`, `src/admin/RestockSection.js:126-137`.
- **Evidence:** Filters run on each render/state change via `useMemo` (good) but inputs update state on every keystroke and no debounce. For large arrays this is O(n) per keystroke.
- **Why problem:** Acceptable for small n; scales linearly and can combine with expensive table rendering.
- **User impact:** Typing lag at 1,000-5,000 products.
- **Recommendation:** Add 150-300ms debounce for search inputs; for very large sets, move filtering server-side with indexed query.
- **Complexity:** Low.

### P-006 (Medium) — Duplicate/overlapping product-related queries across sections
- **Affected:** `src/AdminApp.js:305`, `src/admin/PurchasesSection.js:65-78`, `src/admin/PriceComparisonSection.js:24-39`, `src/admin/RestockSection.js:67-79`.
- **Evidence:** Products are loaded once in AdminApp, but Purchases and Price Comparison each independently fetch full purchase batch history; Restock fetches purchase history for low/out products. Price Comparison also mounts InvoiceReconciliation which receives products.
- **Why problem:** Same domain data fetched multiple times with different patterns; no shared cache/invalidation.
- **User impact:** Extra waiting when switching tabs; repeated bandwidth use.
- **Recommendation:** Centralize purchase-history loading/cache per session and reuse; or load on demand with visible freshness indicator.
- **Complexity:** Medium.

### P-007 (Medium) — Price Comparison / Purchases page through entire `purchase_batches` table
- **Affected:** `src/admin/PurchasesSection.js:61-87`, `src/admin/PriceComparisonSection.js:19-47`.
- **Evidence:** Both loop `for (let offset = 0; ; offset += pageSize)` fetching all pages (`range(offset, offset+pageSize-1)`) until exhausted.
- **Why problem:** Prevents silent omission but creates unbounded load time/memory as history grows.
- **User impact:** Slow tab load; possible browser memory pressure on large stores.
- **Recommendation:** Limit to recent window + "load more"; provide server-side aggregate/RPC for "latest price per product/supplier"; index `(product_id,supplier_id,purchase_date desc,created_at desc)`.
- **Complexity:** Medium.

### P-008 (Low) — Product totals computed by full scan on each relevant render
- **Affected:** `src/AdminApp.js:552-570`, `src/LedgerApp.js:165-180`.
- **Evidence:** `useMemo` over full `products` computes totals. Fine now; recalculates when products array identity changes.
- **Why problem:** Minor CPU cost; duplicates logic (`calc` in LedgerApp, inline in AdminApp).
- **User impact:** Negligible at small/medium sizes; contributes to jank at very large sizes.
- **Recommendation:** Reuse shared calc utility; consider server-side aggregates for dashboard totals.
- **Complexity:** Low.

### P-009 (Low) — Unstable/avoidable recalculation in Stock section
- **Affected:** `src/admin/StockSection.js:102-106`, `93-101`.
- **Evidence:** `totalStock` and `selectedLocationTotal` are computed on every render (not memoized), and `filteredProducts`/`countProducts` filter over all products each time dependencies change.
- **Why problem:** Small but unnecessary work during frequent state updates (count inputs update `counts` state).
- **User impact:** Minor input lag on large product lists.
- **Recommendation:** Memoize totals; debounce count/search filters; consider virtualized table for reconciliation.
- **Complexity:** Low.

### P-010 (Low) — Image/asset optimization not applicable to audited product screens (confirmed by inspection)
- **Affected:** Product screens in `src/AdminApp.js`, `src/LedgerApp.js`, `src/admin/*`.
- **Evidence:** No product image rendering found in audited product/list/detail screens. `AppLayout` uses emoji icons, not image assets.
- **Why problem:** N/A for current product UI; future product images would need lazy loading/dimensions.
- **User impact:** None currently.
- **Recommendation:** If product images are added, use sized thumbnails, lazy loading, and stable placeholders.
- **Complexity:** Low (future).

## 5. Database/Query Findings

### D-001 (High) — Admin product query over-selects (`select('*')`)
- **Affected:** `src/AdminApp.js:305`.
- **Evidence:** `ok(sb.from('products').select('*').order('name'))`.
- **Why problem:** Pulls every column, including fields not shown in table (notes, raw_barcode etc. not used in list) and increases payload.
- **User impact:** Slower load, higher data transfer.
- **Recommendation:** Select list-view columns only; fetch full record for edit form by id when opening edit.
- **Complexity:** Low.

### D-002 (Medium) — Potential N+1-style manual follow-up loading pattern
- **Affected:** `src/AdminApp.js:318-337`.
- **Evidence:** After main `Promise.all`, code performs sequential awaits for shelf batches, manufacturers, brands, suppliers (each separate query). Not per-row N+1, but multiple round trips.
- **Why problem:** Adds latency; failures are swallowed silently (`catch (_e) { set...([]) }`).
- **User impact:** Missing dropdown data (brands/suppliers/manufacturers) with no user-visible error; slower load.
- **Recommendation:** Fetch independent reference data in parallel with error reporting; cache reference tables.
- **Complexity:** Low.

### D-003 (Medium) — Delivery data fetched even when viewing Products
- **Affected:** `src/AdminApp.js:284-304`, `348-351`.
- **Evidence:** `loadAll()` always loads delivery records/payments for selected month and depends on month/selectedPartner. `useEffect` triggers `loadAll()` when `allowed` or `month` changes.
- **Why problem:** Product page entry/load pays for unrelated delivery datasets.
- **User impact:** Slower admin product page.
- **Recommendation:** Scope queries by active section or lazy-load per section.
- **Complexity:** Medium.

### D-004 (Medium) — Missing explicit pagination/cursor for product list endpoints
- **Affected:** `src/AdminApp.js:305`, `src/LedgerApp.js:88-113`.
- **Evidence:** No `limit/range` used for products.
- **Why problem:** Unbounded result set.
- **User impact:** Degrades with catalog growth.
- **Recommendation:** Use range pagination and server-side count.
- **Complexity:** Medium.

### D-005 (Low) — Public ledger nests brand/manufacturer join for all products
- **Affected:** `src/LedgerApp.js:88-113`.
- **Evidence:** Product list query includes `brands (... manufacturers (...))` for every product.
- **Why problem:** Larger payload and heavier query than needed for table view; details needed only on dialog open.
- **User impact:** Slower initial ledger load.
- **Recommendation:** Load base product columns for table; fetch brand/manufacturer details on selection.
- **Complexity:** Low/Medium.

### D-006 (Low) — Error handling inconsistency / swallowed errors
- **Affected:** `src/AdminApp.js:259-264` (shelf batches load catch sets empty, no user error), `src/AdminApp.js:320-337` (manufacturers/brands/suppliers errors swallowed), `src/admin/PurchasesSection.js:79-84` (sets error but also catches globally).
- **Evidence:** empty catches with comments like "Table missing...".
- **Why problem:** Admin may operate with partial reference data and not know why dropdowns are empty.
- **User impact:** Confusing missing brands/suppliers/manufacturers; possible bad data entry.
- **Recommendation:** Show non-blocking warning banners with actionable context; distinguish "table missing migration" from permission/network errors.
- **Complexity:** Low.

### D-007 (Info) — Supabase RPC usage for stock/purchases is a good atomic pattern
- **Affected:** `src/admin/StockSection.js:160-167`, `205-210`; `src/admin/PurchasesSection.js:141-143`.
- **Evidence:** Uses `apply_stock_adjustments` and `record_purchase` RPCs with request IDs.
- **Why problem:** Not a defect; positive reliability pattern.
- **User impact:** Reduces partial-write risk.
- **Recommendation:** Keep; ensure server-side idempotency for request IDs (cannot verify server-side here).
- **Complexity:** N/A.

## 6. Search and Filtering Findings

### S-001 (Medium) — Admin product search is linear scan over many fields on every keystroke
- **Affected:** `src/AdminApp.js:532-550`, input at `1160-1169`.
- **Evidence:** For each product, builds a joined lowercase string (`name/category/barcode/raw_barcode/supplier/invoice`) and checks `includes(term)` on every memo recompute triggered by `productSearch` change.
- **Why problem:** O(n * m) per keystroke (n products, m field text).
- **User impact:** Usually fine for 100-500; can become laggy at 5,000+ especially on mobile.
- **Recommendation:** Debounce input; precompute searchable index per product when loading; consider server-side `ilike`/FTS for large catalogs.
- **Complexity:** Low/Medium.

### S-002 (Medium) — Public ledger search only matches name/category
- **Affected:** `src/LedgerApp.js:156-163`.
- **Evidence:** Filters on `${p.name || ''} ${p.category || ''}` only.
- **Why problem:** Users cannot find products by barcode/brand/supplier from the main ledger.
- **User impact:** Harder lookup for real store workflows.
- **Recommendation:** Define intended searchable fields and align with admin; include barcode/brand where appropriate.
- **Complexity:** Low.

### S-003 (Low) — No search debounce in product-facing screens
- **Affected:** `src/AdminApp.js:1160-1169`, `src/LedgerApp.js:401-408`, `src/admin/SuppliersSection.js:220`, `src/admin/StockSection.js:251/300/338`.
- **Evidence:** `onChange` sets state immediately.
- **Why problem:** Extra renders/fetch triggers in some components.
- **User impact:** Minor.
- **Recommendation:** Add debounce hook/util.
- **Complexity:** Low.

### S-004 (Low) — Broken/unused product search hook/component
- **Affected:** `src/hooks/useProductSearch.js:1-49`, `src/components/BrandBasedSearch.js:1-83`, `src/Path-to-supabase.js:1-18`.
- **Evidence:** `useProductSearch.js` imports `fetchProducts` from `../Path-to-supabase` (wrong relative path; actual file is `src/Path-to-supabase.js`, so from hooks it would be `../Path-to-supabase` which resolves to `src/Path-to-supabase.js`? actually exists) but exports only `useProductSearch` and not `fetchProducts`. `BrandBasedSearch.js` imports `fetchProducts` from `../hooks/useProductSearch` (not exported). `BrandBasedSearch` is not referenced by App/routes (`grep` only found definitions/imports). `fetchProducts` queries `.ilike('name', `${search}%`)` and selects `product_name` column.
- **Why problem:** Dead/broken code path; if wired up later it will fail at build/runtime. Also query shape may not match schema (`product_name`).
- **User impact:** None now (unused), but maintenance hazard.
- **Recommendation:** Remove or fix/export/import consistently; align query columns with actual schema.
- **Complexity:** Low.

## 7. UI/UX Findings

### U-001 (High) — Products admin section lacks key list controls (pagination/sort/column prioritization)
- **Affected:** `src/AdminApp.js:1160-1186`, `1450-1530`.
- **Evidence:** Search and category filter only; table always renders full filtered list; no sort, no page size, no sticky action column, no column density control.
- **Why problem:** Large catalogs become hard to navigate and slow.
- **User impact:** Scrolling fatigue, difficult product lookup/management.
- **Recommendation:** Add pagination, sortable columns (name/stock/buy/sell), and optional compact view.
- **Complexity:** Medium.

### U-002 (Medium) — Products section styling inconsistent with other admin sections
- **Affected:** `src/AdminApp.js:1130` (`<section className="admin-card">`), `src/App.css:132-260`.
- **Evidence:** CSS comment states spacing rules "Applies only to Partners, Salary, Payments and Records & History. Products remains untouched." Products section does not use `admin-spaced-section`.
- **Why problem:** Inconsistent spacing/visual rhythm between Products and other admin pages.
- **User impact:** UI feels uneven/polished in some areas but not others.
- **Recommendation:** Decide intentionally; if desired, apply shared spacing classes or product-specific equivalent.
- **Complexity:** Low.

### U-003 (Medium) — Dense table with many columns causes horizontal overflow on small screens
- **Affected:** `src/AdminApp.js:1451-1523`, `src/App.css:28-40`, `87`.
- **Evidence:** Table has 11 columns; global table min-width 860px and `.dt table{min-width:640px}`. Wrapper has `overflow:auto` but no mobile card/list alternative.
- **Why problem:** On phones, users must horizontally scroll and lose context.
- **User impact:** Poor mobile usability for product management.
- **Recommendation:** Provide responsive card layout for narrow screens or prioritize columns with expandable details.
- **Complexity:** Medium.

### U-004 (Medium) — Action buttons in product rows are small and close together
- **Affected:** `src/AdminApp.js:1498-1516`, `src/App.css:16`, `40`, `178-181`.
- **Evidence:** Edit/Delete use `btn ghost small`; `.act` uses `gap:6px`.
- **Why problem:** Touch targets may be tight on mobile; delete is adjacent to edit.
- **User impact:** Mis-taps, accidental destructive action risk.
- **Recommendation:** Increase spacing/touch target size on mobile; separate destructive action; keep confirm (already present).
- **Complexity:** Low.

### U-005 (Medium) — Missing explicit loading state for products table
- **Affected:** `src/AdminApp.js:1109-1126`, `1450-1529`.
- **Evidence:** There is a generic `Loading data...` notice (`loading && ...`) but the table still renders old/empty state without skeleton/context. Initial products may appear as "No products available" only when not loading.
- **Why problem:** State transition can be ambiguous during refresh.
- **User impact:** Users may misread empty/loading state on slow network.
- **Recommendation:** Show table skeleton/spinner specific to products; preserve stale data label during refresh.
- **Complexity:** Low.

### U-006 (Low) — Form validation feedback is mostly global, not field-level
- **Affected:** `src/AdminApp.js:1188-1448`, validation in `403-451`.
- **Evidence:** Errors set via `setErr` and rendered as global notice (`src/AdminApp.js:1124`); no per-field error markers except browser `required`.
- **Why problem:** Users must locate the problematic field manually.
- **User impact:** Slower correction, especially on long forms.
- **Recommendation:** Add inline field errors and `aria-invalid`/describedby.
- **Complexity:** Medium.

### U-007 (Low) — Accessibility gaps in several controls
- **Affected:** `src/AdminApp.js:1130+` (icon-only/visual cues limited), `src/components/AppLayout.js:48-89` (drawer backdrop clickable div), product table actions have text but no table caption.
- **Evidence:** Backdrop is `<div ... onClick={closeDrawer} aria-hidden="true" />` (`AppLayout.js:48`) but no keyboard ESC handling for drawer; modal uses native `<dialog>` in LedgerApp (good) but Admin uses custom form panel, not modal dialog. Products table has no `<caption>`.
- **Why problem:** Keyboard/screen-reader affordances are incomplete.
- **User impact:** Reduced accessibility for keyboard/screen-reader users.
- **Recommendation:** Add Escape handling/focus trap for drawer, captions/summary for tables, field-level error associations.
- **Complexity:** Medium.

### U-008 (Low) — Product dialog in LedgerApp is generally solid but has minor UX constraints
- **Affected:** `src/LedgerApp.js:644-703`, `src/App.css:44-49`.
- **Evidence:** Uses native dialog with close on `onClose`; body overflow is manually toggled. `showModal()` in try/catch. No focus return management beyond browser default.
- **Why problem:** Minor; manual body overflow management can get out of sync in edge cases.
- **User impact:** Low.
- **Recommendation:** Rely on dialog behavior where possible; ensure close restores focus to triggering row.
- **Complexity:** Low.

## 8. Functional Reliability Findings

### R-001 (High) — Broken product search code path (unused but defective)
- **Affected:** `src/components/BrandBasedSearch.js:3,39`; `src/hooks/useProductSearch.js:3,25`; `src/Path-to-supabase.js:8-16`.
- **Evidence:** `BrandBasedSearch` imports `fetchProducts` from `../hooks/useProductSearch` but hook exports no `fetchProducts`. Hook imports from `../Path-to-supabase`. Static inspection shows mismatch; component not referenced in routes.
- **Why problem:** Dead code is broken and misleading; future reuse will fail.
- **User impact:** None in current routed UI; developer confusion / latent bug.
- **Recommendation:** Delete or repair and test; if needed, move fetch function to a real module and export consistently.
- **Complexity:** Low.

### R-002 (High) — Admin product actions depend on broad reloads with partial error swallowing
- **Affected:** `src/AdminApp.js:318-337`, `493-498`, `517-522`.
- **Evidence:** After save, code closes form and calls `loadAll()`. `loadAll()` swallows manufacturers/brands/suppliers errors silently. Delete updates local list optimistically then doesn't reload.
- **Why problem:** UI can show stale/incomplete related data after operations; delete path diverges from save path.
- **User impact:** Missing supplier/brand options or inconsistent totals after actions.
- **Recommendation:** Standardize post-mutation refresh; surface partial-load warnings.
- **Complexity:** Low/Medium.

### R-003 (Medium) — No duplicate-product protection in UI or client-side check
- **Affected:** `src/AdminApp.js:403-499`.
- **Evidence:** Save validates name/prices but does not check for existing product with same name/barcode before insert.
- **Why problem:** Duplicate catalog entries can be created.
- **User impact:** Confusing search results, incorrect stock/profit reporting.
- **Recommendation:** Add duplicate warning (name/barcode) and/or DB uniqueness constraints where business rules allow.
- **Complexity:** Medium (depends on schema/business rules).

### R-004 (Medium) — Race/staleness risk from concurrent edits and full reloads
- **Affected:** `src/AdminApp.js:403-499`, `266-350`.
- **Evidence:** Edit form saves by id but uses no optimistic concurrency/version check; loadAll fetches latest state after save. Two admins editing same product can overwrite each other silently ("last write wins").
- **Why problem:** Lost updates.
- **User impact:** Price/stock-related fields overwritten unexpectedly.
- **Recommendation:** Add `updated_at`/version check in update predicate or use server-side conflict detection.
- **Complexity:** Medium.

### R-005 (Medium) — Product deletion has no dependency handling beyond DB error
- **Affected:** `src/AdminApp.js:501-522`.
- **Evidence:** Deletes product row directly. Errors shown as generic message.
- **Why problem:** Products referenced by batches/stock/movements may fail deletion due to FK constraints; UI doesn't explain remediation.
- **User impact:** "Could not delete" dead end.
- **Recommendation:** Pre-check references and offer archive/soft-delete pattern.
- **Complexity:** Medium.

### R-006 (Low) — `loadAll` hook dependency omission / stale closure risk
- **Affected:** `src/AdminApp.js:346-351`.
- **Evidence:** `useEffect(() => { if (allowed) loadAll(); }, [allowed, month]); // eslint-disable-line` while `loadAll` depends on `allowed, month, selectedPartner, loadShelfBatches`.
- **Why problem:** Stale selectedPartner behavior and hidden dependency bugs.
- **User impact:** Potentially inconsistent history/partner state; maintainability risk.
- **Recommendation:** Fix hook dependencies or restructure data loading.
- **Complexity:** Low.

### R-007 (Low) — Public ledger load errors are shown but no retry/backoff state differentiation
- **Affected:** `src/LedgerApp.js:81-123`, `419`.
- **Evidence:** Single `status` string for load errors; refresh button exists.
- **Why problem:** Limited diagnostics; no empty-vs-error distinction beyond message.
- **User impact:** Minor.
- **Recommendation:** Separate error/empty/loading UI states.
- **Complexity:** Low.

## 9. Responsive Design Findings

### RS-001 (Medium) — Wide data tables rely on horizontal scrolling on small screens
- **Affected:** `src/AdminApp.js:1451-1523` (products table), other admin tables; `src/App.css:28-40, 87`.
- **Evidence:** Table min-width 860px globally; wrappers use `overflow:auto`. No mobile-specific product card view.
- **Why problem:** Horizontal scroll hides context and action buttons.
- **User impact:** Poor phone usability.
- **Recommendation:** Responsive stacked rows/cards for key columns on <=600px.
- **Complexity:** Medium.

### RS-002 (Low) — Admin shell mobile drawer behavior is basic
- **Affected:** `src/components/AppLayout.js:48-95`, `src/App.css:280-289`.
- **Evidence:** Drawer opens via state; backdrop click closes; body overflow toggled. No Escape key handler/focus trap.
- **Why problem:** Keyboard/mobile accessibility limitation.
- **User impact:** Minor accessibility inconvenience.
- **Recommendation:** Add Escape close and focus management.
- **Complexity:** Low.

### RS-003 (Low) — Products form uses grid that collapses on very small screens (good) but long form still heavy
- **Affected:** `src/AdminApp.js:1189-1448`, `src/App.css:58`.
- **Evidence:** Grid becomes single-column under 520px.
- **Why problem:** Form is long; no sectioning/progressive disclosure.
- **User impact:** Scroll fatigue on mobile.
- **Recommendation:** Group fields into collapsible sections (basic/pricing/supplier/metadata).
- **Complexity:** Low/Medium.

## 10. Testing Results

### Commands executed (safe/read-only to source)
1. `git status --short` — confirmed only pre-existing `M src/LedgerApp.js` before audit.
2. `CI=true npm test -- --watchAll=false`
   - **Result:** FAIL (1 test suite failed, 1 passed; 1 test failed, 23 passed).
   - **Failure:** `src/App.test.js:7` `getByRole('link', { name: /admin panel/i })` found multiple matching links. Current UI renders "Admin Panel" in header and sidebar quick link (`src/LedgerApp.js:340-342`, `src/components/AppLayout.js:69-75`).
3. `npm run build`
   - **Result:** PASS (`Compiled successfully.`). Output: `build/static/js/main.3d1f3f09.js` (+8.78 kB gzip noted by build), `build/static/css/main.1f5980cc.css`, `build/static/js/453.41fcfb7d.chunk.js`.

### Notes
- Build created `build/` artifact in working directory (no source files modified). 
- No browser runtime profiling/console capture was executed in this audit environment (no running app/browser session instrumented). Browser-dependent findings are marked unverified where applicable.

## 11. Prioritized Issue List

| ID | Severity | Area | Finding | Status |
|---|---|---|---|---|
| P-001 | High | Admin data loading | `loadAll()` reloads unrelated domains on product actions | Confirmed |
| P-002 | High | DB/query/render | Full product table loaded without pagination | Confirmed |
| P-003 | High | Rendering | All filtered product rows rendered at once | Confirmed |
| R-001 | High | Reliability | Broken/unused product search hook/component import-export mismatch | Confirmed |
| D-001 | High | DB/query | Admin uses `select('*')` for products | Confirmed |
| P-004 | Medium | Rendering architecture | Monolithic AdminApp state causes broad re-renders | Confirmed |
| P-005 | Medium | Search/filter | No debounce; linear scans per keystroke | Confirmed |
| P-006 | Medium | Query duplication | Purchase history fetched separately by multiple sections | Confirmed |
| P-007 | Medium | DB/query scalability | Full `purchase_batches` pagination loops load entire history | Confirmed |
| D-002 | Medium | DB/query | Sequential reference-data fetches + swallowed errors | Confirmed |
| D-003 | Medium | DB/query | Delivery queries run during admin product load | Confirmed |
| D-004 | Medium | DB/query | No product list pagination/cursor | Confirmed |
| S-002 | Medium | Search UX | Public ledger search misses barcode/brand fields | Confirmed |
| U-001 | Medium | UI | No pagination/sort for product management table | Confirmed |
| U-002 | Medium | UI consistency | Products section not using shared admin spacing pattern | Confirmed |
| U-003 | Medium | Responsive | Wide product table requires horizontal scrolling | Confirmed |
| U-004 | Medium | UI safety | Small/adjacent row actions increase mis-tap risk | Confirmed |
| R-002 | Medium | Reliability | Partial refresh/error swallowing after mutations | Confirmed |
| R-003 | Medium | Data integrity | No duplicate name/barcode guard in product form | Confirmed |
| R-004 | Medium | Concurrency | Last-write-wins product edits (no conflict detection) | Potential risk (code-based) |
| R-005 | Medium | Reliability | Delete lacks dependency-aware handling | Confirmed |
| RS-001 | Medium | Responsive | Table-only layout on mobile | Confirmed |
| P-008 | Low | Rendering | Totals recalculated by full scan | Confirmed (minor) |
| P-009 | Low | Rendering | Stock totals/filters not memoized/debounced | Confirmed (minor) |
| D-005 | Low | DB/query | Ledger loads nested brand/manufacturer for all rows | Confirmed |
| D-006 | Low | Error handling | Reference-data errors swallowed | Confirmed |
| S-003 | Low | Search UX | Missing debounce across inputs | Confirmed |
| U-005 | Low | UI state | No product-table-specific loading skeleton | Confirmed |
| U-006 | Low | Forms | Global-only validation feedback | Confirmed |
| U-007 | Low | Accessibility | Drawer keyboard/focus gaps, no table captions | Confirmed |
| R-006 | Low | Reliability | `loadAll` effect deps lint-suppressed/stale risk | Confirmed |
| R-007 | Low | Reliability | Limited load error differentiation in ledger | Confirmed |
| P-010 | Low | Assets | No product images currently; future risk only | Confirmed/Informational |

## 12. Recommended Optimization Strategy

1. **Split data domains and queries (highest ROI):** separate product/brand/supplier/manufacturer loading from delivery/shelf-batch loading; add targeted refreshes.
2. **Introduce list pagination and narrower payloads:** server-side paged products list with selected columns; fetch full product detail only for edit.
3. **Reduce render cost:** paginate/virtualize product table; extract ProductTable/ProductForm components; memoize row components.
4. **Make search scalable:** debounce input, precompute normalized search fields, and move to server-side search for large catalogs.
5. **Consolidate purchase-history access:** shared cached loader or server-side aggregates for latest supplier price and restock history.
6. **Harden UX states:** explicit loading/empty/error/partial-data banners; field-level validation; responsive product list layout.
7. **Fix broken dead code and test drift:** remove/repair unused search component/hook; update App test to reflect multiple valid Admin Panel links or use more specific query.

## 13. Suggested Implementation Order

1. **Safety/quick wins:** fix broken unused search module or remove it; fix `App.test.js` selector; add error surfacing for swallowed reference-data failures.
2. **Data loading split:** refactor `loadAll()` into domain loaders; stop reloading delivery data on product actions.
3. **Product list scalability:** add pagination + column selection + server-side search.
4. **UI improvements:** responsive table/cards, loading skeleton, row action spacing, form field validation.
5. **Cross-section query optimization:** purchase history caching/aggregation for Purchases/Price Comparison/Restock.
6. **Structural refactor:** extract Admin Products module from `AdminApp.js` monolith.

## 14. Risks and Dependencies

- **Schema uncertainty (unverified):** actual Supabase table columns/indexes/RLS constraints were not inspected via live DB. Recommendations involving indexes/constraints require schema verification.
- **Business rules (unverified):** duplicate product policy (by name/barcode/pack size) needs product decision.
- **Migration-dependent tables:** code already contains fallbacks for missing `suppliers`/`brands`/`manufacturers`/`product_shelf_batches` tables (`src/AdminApp.js:319-337`, etc.).
- **Concurrency behavior (unverified server-side):** RPC idempotency/transaction semantics for `record_purchase` and `apply_stock_adjustments` cannot be confirmed from client code alone.
- **UI visual verification:** no live browser screenshot/responsive interaction test was run; responsive findings are based on source/CSS inspection.

## 15. Final Assessment of Production Readiness

**Assessment: Conditionally usable for small catalogs, not production-ready for growing product datasets without optimization.**

- **For ~100 products:** likely usable with minor UX/perf rough edges.
- **For ~500-1,000 products:** increasing risk from full-table fetch/render and broad admin reloads.
- **For ~5,000 products:** high risk of slow loads, sluggish search/rendering, and heavy purchase-history processing in related sections.

The most urgent production risks are data-loading fan-out, lack of pagination/windowing, and broken/unclear reliability signals. The production build passes, but automated tests are not fully green due to an outdated UI selector in `App.test.js`.

## Evidence Appendix (Key References)

- Admin product CRUD/list: `src/AdminApp.js:185-220`, `266-350`, `368-570`, `1129-1537`.
- Admin routing/layout: `src/App.js:11-19`, `src/components/AppLayout.js:25-39`.
- Public ledger product load/search/detail: `src/LedgerApp.js:81-123`, `156-180`, `400-489`, `644-703`.
- Stock module: `src/admin/StockSection.js:46-106`, `149-224`, `296-381`.
- Suppliers product assignment: `src/admin/SuppliersSection.js:124-149`, `292-351`.
- Purchases full-history load: `src/admin/PurchasesSection.js:57-87`, `120-161`.
- Price comparison full-history load: `src/admin/PriceComparisonSection.js:19-101`.
- Restock history/selection: `src/admin/RestockSection.js:47-158`.
- Broken search files: `src/hooks/useProductSearch.js:3-49`, `src/components/BrandBasedSearch.js:3-55`, `src/Path-to-supabase.js:4-17`.
- Styling/responsive: `src/App.css:26-40`, `58`, `87`, `132-260`, `280-304`.
- Test/build evidence: `src/App.test.js:1-8`; commands run: `CI=true npm test -- --watchAll=false` (failed as above), `npm run build` (passed).

*Audit performed without modifying source/configuration and without exposing secret values.*
