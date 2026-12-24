# Admin operations release

This release does not post stock, tax, settlement, refunds, purchases, notifications,
or orders. It adds review controls on existing scoped reads. No database migration
or settings publication is required.

| Admin entry point | What it verifies | What remains unverified |
| --- | --- | --- |
| Inventory Reconciliation → Physical Count Checklist | Recorded negatives, 40 priority zero balances, missing barcode list; workbook shows unit and leaves count blank | Shelf and back-room counts; no bulk adjustment |
| Touch Sale Reports → Daily Closing | Recorded tenders from saved counter bills and entered comparison amounts | Bank settlement, historical all-shift cash closing; no posting |
| Touch Sale → Online Orders | Exact existing online order opens in Orders | Counter collection and split refunds; no second bill |
| Purchase History → Received Batch Review | Purchase-line batch and expiry coverage, received quantity | Opening lot balances, allocation and immutable sale/return cost |
| HSN Master → GST / CESS review | Current stored tax fields and review CSV | Supplier/CA-confirmed rates; no changes to billing guards |
| App Studio → Preview & Publish Check | Anonymous published settings read and matching Store Hours | Customer website/app consumption, checkout enforcement and notification delivery |

The restore drill uses only a disposable fixture. It does **not** certify a
recoverable production AppHost backup. Before broader schema or stock changes,
verify an actual recovery point and authorized isolated restore; see STEP-2.md
and STEP-13-16.md. No full download of customer/order data is needed for this
code-only rollout. Retain public catalog views while mapping storefront
dependencies; do not revoke existing read grants blindly.

Rollback: deploy the prior verified frontend commit if needed. No database
rollback is required. When smoke-checking live, use read-only navigation; do not
post test bills, made-up counts or refunds.
