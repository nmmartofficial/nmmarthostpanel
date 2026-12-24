# NM Mart admin audit fixes · combined release

One review branch holds steps 1–5 and the related reporting/printing fixes. The production database and Vercel have not been changed on this branch. No real receipts, share links, customer messages, wallet entries, orders or stock changes were created by the tests.

## Deploy as a single reviewed release

1. Verify the target is the original AppHost and the live schema has the existing wallet, order history, POS bill and partial-return functions. Review the per-feature README files. On that target, apply **only** these staged SQL files in this order; do not replay the legacy SQL directory or run a broad database push:
   1. `qa/wallet-vouchers/wallet-vouchers.sql`
   2. `qa/order-contact-corrections/order-contact-corrections.sql`
   3. `qa/master-category-safety/master-category-safety.sql`
   4. `qa/digital-bill-sharing/digital-bill-sharing.sql`
2. Verify database grants and schema via read-only metadata checks. Confirm no browser integration depends on directly changing protected financial order fields. Roll out the corresponding frontend together. Leave the legacy fallback print path available. Reload already-open admin tabs after deployment.
3. Confirm live asset and route availability. Run the versioned local test fixtures before release. Do not post a dummy live wallet voucher, submit a live sale, create a live share URL, send a customer WhatsApp or print unless separately requested.

## Included extras

- Sales, billed items and stock CSV download; saved item line amounts shown as unavailable if incomplete.
- Purchase History → Received Batch Expiry displays saved batch and expiry records. The received quantity is **not** the remaining lot balance; inventory is not reserved or adjusted. True remaining batch stock requires lot-aware sale, return and wastage tracking.
- Sales & Expense Summary expressly does not claim to be profit. Actual profit needs authoritative cost of goods sold and reconciled returns/refunds; current purchase spend cannot replace COGS.
- Corrected notification read-state handling without sending notifications. Replaced fixed/fake device statuses with per-tab activity; did not test physical equipment or the paper cutter. Shift printing/export placeholders are no longer presented as actions.
