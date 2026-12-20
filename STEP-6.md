# Step 6 — Purchase entry and inventory alerts

Select active products under Stock Alerts and use Prepare purchase. The in-memory draft starts at one unit per product. Review quantity, purchase rate and GST before saving. Leaving the form discards unsaved edits. No purchase order is sent.

Rates exclude GST. Round the extended base and then GST per line to paise, half up. Keep invoice totals in paise without whole-rupee rounding. An expiry date equal to the store day is treated as expired. Total Alerts counts distinct products, so expiry and stock filters may overlap. Missing reorder limits default to zero, matching reporting.

Duplicate checks cover the current draft and loaded supplier invoices. Exact barcode matching preserves leading zeros when stored as text. Ambiguous codes require manual selection.

## Release checks

Run npm run check. In staging, confirm create_purchase_atomic accepts the existing p_payload contract and returns purchase_id. Verify supplier and store isolation, invoice uniqueness under concurrent requests, decimal quantities, line tax, payments, stock and inventory logs. Confirm rollback on a rejected item and reconcile a lost response against purchase history before retrying. Local tests use synthetic data and do not establish these database guarantees.
