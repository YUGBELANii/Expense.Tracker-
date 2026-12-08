# Product, Supplier and Stock Workflow Simplification

**Branch:** `feature/simplified-product-stock-workflow`  
**Scope:** Product entry, supplier assignment, purchase history, stock quantity control and internal stock ledger.  
**Implementation:** PR #21 merged to main; automated tests and production build passed.  
**Database:** `single_product_stock_workflow` migration applied to the linked Supabase production project and verified.

## Operating decision

The product record is the source of truth for current stock quantity.

- **Products** hold the current quantity, unit, pack size / unit weight, low-stock threshold and preferred supplier.
- **Suppliers** are stored once and can be assigned to products as their preferred supplier.
- **Purchase history** records who supplied a product, quantity purchased, cost, date, invoice and optional batch / expiry details. It does not change current stock.
- **Stock Control** is for setting the current physical quantity. It does not ask the operator for a location, movement type or reason.
- **Stock audits** remain an optional controlled count/review/approval workflow. Their internal ledger location is selected automatically and is not shown to the operator.

## Why Purchase History remains in the live application

Purchase history is useful for supplier traceability, invoice references, historical buying prices, batch and expiry records. It is not a second stock-control screen.

The earlier combined Receive Stock workflow is removed. A purchase record will never silently increase or decrease the product's current quantity. The operator updates current quantity in Product setup or Stock Control.

This keeps the live purchase ledger while removing the confusing duplicate stock operation.

## Changes

### Add / edit product
- Added opening/current stock quantity.
- Added pack size / unit weight (examples: 500 g, 1 kg, 250 ml).
- Kept the unit field (piece, kg, litre, etc.).
- Added preferred supplier selection from the existing supplier directory.
- Product save updates the quantity through the existing audited stock-adjustment RPC, not by writing a separate untracked balance.

### Supplier directory
- Added a preferred-supplier assignment form for an existing product.
- Shows which products are assigned to each supplier.
- Product form also allows assigning the preferred supplier directly.
- A product has one preferred supplier. Each purchase history row can still record a different actual supplier, so supplier choice is not permanently locked.

### Purchase History
- Renamed the navigation item to Purchase History.
- The form records purchase details only.
- Selecting a product automatically suggests its preferred supplier.
- Removed stock location and Receive Stock wording.
- Shows a clear explanation that saving a purchase record does not change stock.

### Stock Control
- Removed location, movement-type and reason controls from the operator workflow.
- Shows product, current quantity, unit, pack size / weight and low-stock threshold.
- Operator selects a product and enters the new physical quantity.
- Uses the existing stock-adjustment RPC behind the scenes so stock movement history and product quantity stay synchronized.

### Stock audits
- Removed the location picker and location names from the audit UI.
- New audits automatically use the hidden Inventory ledger bucket.
- Audit counting, review, approval and reconciliation remain available.

## Database compatibility

The existing database already contains:
- `products.quantity`
- `products.unit`
- `products.pack_size`
- `products.preferred_supplier_id`
- organization-scoped `suppliers`
- `purchase_batches`
- stock balances and movement ledger tables

The new migration:
1. Creates one internal `Inventory` ledger location per organization.
2. Adds a trigger so new organizations also receive that internal ledger location.
3. Consolidates any existing location balances into one product-level balance while preserving each product's total quantity.
4. Keeps historical movement and audit rows.
5. Removes the previous `receive_stock` RPC so the obsolete combined workflow cannot be called.

The internal location is an implementation detail only; operators no longer select or manage locations.

## Production preflight observed before migration

| Organization | Products | Suppliers | Purchases | Locations | Balances | Movements | Audits |
|---|---:|---:|---:|---:|---:|---:|---:|
| Existing workspace | 2 | 1 | 1 | 0 | 0 | 0 | 0 |
| Second workspace | 0 | 0 | 0 | 0 | 0 | 0 | 0 |

After migration, each organization has one hidden `Inventory` ledger bucket. The active workspace has two zero-quantity product balance rows; the second workspace has none. Existing product, supplier and purchase-history records remain. No stock movements or audits were created.

The existing product had quantity 0. The existing supplier and purchase history row were retained. No supplier was auto-assigned because the existing product had no preferred supplier reference.

## Validation status
- GitHub Actions tests passed.
- Production build passed.
- Supabase migration applied successfully.
- Verified one internal Inventory bucket per organization.
- Verified the obsolete `receive_stock` RPC is absent and `record_purchase` remains available.
- Still required: test product create/edit with opening/current quantity.
- Still required: test preferred supplier assignment from both Products and Suppliers.
- Still required: test Purchase History and verify stock quantity does not change.
- Still required: test Stock Control and verify quantity, unit and pack size are displayed without location controls.
- Still required: test stock audit creation and reconciliation using the hidden Inventory bucket.
- Still required: perform visual checks on a narrow Android screen.

No product, supplier or purchase-history records are deleted by this change.
