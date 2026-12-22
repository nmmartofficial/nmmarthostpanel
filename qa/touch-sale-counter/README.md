# AppHost Touch Sale: counter workspace and backend contracts

Target: the existing NM Mart AppHost workspace (NMM001). Do not change the
Vercel Supabase project variables or connect POS to the self-hosted gateway.

## Reuse already verified

- Authentication and tenant roles resolve through the existing admin workspace.
  POS shift, checkout, and held bill RPCs grant EXECUTE to authenticated, not anon.
- `pos_checkout_once` already serializes a request ID, locks the cashier shift and
  item rows, and writes orders, order items, stock logs and payments atomically.
  Its private receipt ledger records real cash, UPI and card splits.
- `pos_held_bill_*` already handles concurrent, distinct held drafts; there is
  no content/amount uniqueness rule. Do not recreate that table.
- `pos_order_returnable_items` and `process_pos_return` already support returns
  in Orders. Wallet/loyalty have existing master and transaction tables.
- Realtime already publishes products and orders. Held bills deliberately lack
  direct staff SELECT; do not broaden access only to subscribe to their rows.
- The existing bill number is assigned by the database BEFORE INSERT trigger;
  it is not a configurable financial-year series. Its current fixed-width lpad
  must not be reused unchanged for counters at and beyond 1,000.

## Counter release

Keyboard-wedge scan for known barcodes without input focus; F3 scanner, F2 last
quantity, Alt+G bill grid/search, Alt+C customer and Alt+H hold; touchscreen number
and weight keypad; Save draft reuses hold. Excel/CSV import validates barcode and
quantity against the existing catalog, previews rejected rows, and only updates
the draft cart. Purchase rate column renders only for admin and super_admin
(current catalog API grants unchanged). The read-only scoped ticker uses the
existing receipt split, never infers a tender for historical mixed bills, and
refetches on order-cache changes, visibility/online and a 20-second fallback.

## Gates for remaining write workflows

- R To C and N need the owner's exact actions. Don't implement retail/credit
  rate aliases or open a product editor without that decision.
- Local/interstate changes require an authoritative place-of-supply and GST/cess
  line and header computation in the same backend checkout, not a UI-only toggle.
- Decide fiscal series prefix/reset and preserve earlier bill numbers. Verify
  simultaneous allocations and rejection of cross-tenant collisions.
- Reuse eligible-return and wallet ledgers. Credit note issuance/redemption,
  bank references, wallet debit, loyalty redemption, and online-order linking
  are not wired by this release. Inventory for a linked online order must not
  be deducted twice.
- Several requested controls (anniversary, salesperson, scheme, challan, and
  editing settled bills) require verified fields/roles and agreed workflow.
  Preserve historical invoices; don't overwrite posted payments or tax data.

QA: `npm run check` and
`node qa/touch-sale-v2/checkout-v2.test.mjs --with-negative-stock --with-order-number-contract --with-counter-ticker`.
