# Mobile Operations & Inventory Workflow Report

**Project:** Commercial Inventory Core  
**Branch:** `feature/mobile-operations-ux`  
**Status:** PR #19 merged to main; the additive Supabase RPC migration was applied to the linked production project. A real stock receipt and physical-device visual QA remain outstanding.

## Why this work was needed

The supplied mobile screenshots showed a workspace that could exceed the phone viewport, an organization-access screen that could remain on a plain loading message, and stock workflows that required users to understand separate purchase and stock-adjustment screens.

## Changes made

### 1. Mobile layout hardening
- Constrained the application shell, content panels, form grids and controls to the available viewport width.
- Prevented wide tables and nested layouts from expanding the whole page horizontally.
- Kept wide data tables inside their own horizontally scrollable containers.
- Added narrower-phone adjustments for cards, form controls, header actions and stock-audit rows.
- Kept the existing desktop table structure rather than removing useful columns.

### 2. Organization access loading and recovery
- Replaced the plain waiting message with a small loading skeleton and explanatory status.
- Added a 12-second timeout to organization membership lookups.
- Added a dedicated failure state with Retry and Sign out actions.
- Kept the existing fallback query for deployments where the extended business-setup columns are unavailable.
- Distinguished a failed membership lookup from a user who successfully loaded but has no organization membership.

### 3. Receive Stock workflow
- Reframed the purchase entry screen as **Receive stock**.
- Users select a product, supplier, quantity, purchase cost, location and date in one form.
- Invoice, batch, manufacturing date, expiry date and note remain available as optional fields.
- Supplier selection is attached to each purchase record. This supports multiple suppliers for the same product; it does not force one permanent supplier onto the product.
- The screen now explains that receiving stock records the purchase and stock movement together.

### 4. Atomic backend operation
Added migration `2026-12-08_atomic_stock_receiving.sql` with an organization-scoped `receive_stock` RPC.

The RPC:
1. Checks that the signed-in user has an authorized organization role.
2. Verifies or chooses a stock location.
3. Calls the existing organization-aware purchase-recording function.
4. Calls the existing stock-adjustment ledger function using the same request ID.
5. Returns the updated product stock quantity.

Both operations run in one database transaction. If either step fails, the transaction rolls back. The shared request ID also lets the underlying functions recognize a replay rather than applying the same receipt twice.

### 5. Clearer stock corrections
- Renamed the stock form to **Update stock quantity**.
- Described it as the place for counts and corrections, not normal deliveries.
- Reworded the operations into shop-facing language: set actual quantity, reconcile physical count, or add missing quantity.
- Replaced free-text reason entry with common reason choices.
- Directed new deliveries to Receive stock.

## How users will operate it

**Adding a new supplier:** register the supplier once in Supplier Directory.

**Receiving a delivery:** open Purchases / Receive stock, choose the product and supplier, enter quantity and cost, select a location, add any invoice or batch details, then receive stock. The purchase history and stock movement are recorded together.

**Correcting an existing balance:** open Stock control, select the product and location, choose the relevant correction/count action, enter the verified quantity and reason, then save.

**Counting and approving stock:** the existing Stock Audits workflow remains available for formal counts, review and reconciliation.

## Safety and scope

- No production inventory rows were created or changed.
- No production database migration was applied as part of this work.
- The new SQL migration is included in the code branch for review and must be applied to the target Supabase environment before the new Receive stock screen can successfully call the RPC.
- Existing stock-audit functions and movement ledger are reused; this work does not replace them.
- Supplier selection remains per purchase, preserving the ability to buy from different suppliers.
- The existing purchase history remains available.

## Validation still required

- GitHub Actions tests and production build passed.
- Supabase migration applied and RPC existence/execute privilege verified.
- Test a real receipt with a product, supplier and location.
- Verify the purchase batch, stock balance and stock movement are created once.
- Retry the same request and verify no duplicate quantity is added.
- Test invalid supplier/location, insufficient permissions and failed transactions.
- Inspect the app on narrow Android screens and verify no document-level horizontal scrolling.
- Test slow network, timeout, retry and no-organization states.

## Current limitation

The screenshots supplied were used to identify the problems, but this branch has not been rendered in a live browser or tested on a physical phone. CSS changes reduce the known overflow causes; visual confirmation on target devices is still required.
