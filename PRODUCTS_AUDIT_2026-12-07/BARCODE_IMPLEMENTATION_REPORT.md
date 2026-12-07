# Barcode Management Implementation Report

**Date:** 2026-12-07  
**Scope:** Commercial Inventory product barcode management. No production database or production data was changed.

## Existing architecture inspected

- `src/App.js` mounts `CommercialApp`, so barcode work was integrated there rather than the legacy `AdminApp` route.
- `CommercialApp` loads products with `organization_id` filtering from the signed-in membership and already exposed an optional `barcode` field in the product model/form.
- The product form previously supported creation only; the catalogue had no edit action or barcode search.
- No barcode scanning/generation dependency was installed. The implementation therefore uses browser keyboard events for keyboard-wedge scanners, the native `BarcodeDetector` API when available, and a small local Code 128 renderer.
- Checked-in migrations did not contain a tenant-scoped barcode uniqueness constraint. Existing RLS and organization membership policies were left unchanged.

## Implemented

### Manual and generated barcodes

- Barcode remains optional; blank values are stored as `NULL`.
- Manual values are trimmed and validated as printable ASCII, with an 80-character limit.
- Duplicate checks query `products` by the current `organization_id` before insert/update and exclude the product being edited.
- Database unique-constraint errors (`23505`) are translated into a clear duplicate message, covering concurrent writes.
- Internal values use an `INT-...` prefix and random/time components. They are Code 128-compatible internal identifiers and are not presented as manufacturer-issued EAN/UPC values.
- Regeneration prompts for confirmation when an existing barcode would be replaced.

### Scanner support

- USB/Bluetooth keyboard-wedge scanners are captured through a short key buffer terminated by Enter. Scanner Enter does not submit the product form.
- A detected known barcode filters the catalogue and reports the matching product.
- An unknown barcode is reported clearly and can be assigned to the current product.
- Camera scanning uses `BarcodeDetector` plus `getUserMedia` when the browser supports both. Permission failures, unsupported browsers, and unavailable camera access show a manual/scanner fallback.
- Camera streams and timers are cleaned up when the scanner closes or unmounts.

### Product integration and labels

- Add and edit product use the same barcode controls.
- Existing products without barcodes remain valid and display an em dash.
- Catalogue search matches product name, category, and barcode.
- The catalogue provides an expandable barcode preview. Generated or existing labels can be downloaded as SVG or printed through the browser print dialog.

## Database migration prepared

`supabase/migrations/2026-12-07_product_barcodes.sql`:

- Adds `products.barcode` if absent.
- Adds a partial unique index on `(organization_id, barcode)` only when the barcode is non-null and non-blank.
- Does not alter RLS policies or apply any production change.

The migration assumes the existing tenant schema has `products.organization_id`, as used by the active Commercial Inventory queries. Review and apply it through the project’s normal migration process after checking existing duplicate values. If duplicates already exist within an organization, the index creation will fail until those records are resolved.

## Verification

- `CI=true npm test -- --watchAll=false` — passed: 3 suites, 27 tests.
- `npm run build` — passed: production compilation completed successfully.
- `git diff --check` — passed.
- Utility tests cover optional/manual validation, generated identifier uniqueness against supplied existing values, Code 128 start/stop output, and SVG data URL generation.

## Limitations and unverified items

- Camera scanning was not runtime-tested with a physical camera or browser permission prompt in this environment. The code is feature-detected and provides a manual fallback; camera support should be verified on target browsers/devices.
- No live authenticated Supabase organization was available, so duplicate detection, tenant isolation, and the new unique index were not exercised against production-like data.
- The implementation uses the browser’s native `BarcodeDetector`; browsers without that API require a keyboard-wedge scanner or manual entry. Adding a third-party camera decoder would be a separate dependency decision.
- The checked-in schema does not expose a full base products-table migration, so existing barcode column type and all deployed constraints were inferred from the application and tenant migrations. The prepared migration is intentionally additive and unapplied.
