# Online order handoff: no duplicate POS sale

Touch Sale → Online Orders → Open order opens the original eligible order detail
in a new tab. An existing active cart remains untouched. No order, payment, stock,
fee, refund, or wallet write is performed by the link. The signed-in Orders workspace
still authorizes the route, and the handoff resolves only an open online order from
the active tenant + company list. It does not interpret order type as the source of
truth (web orders can carry a counter type label). It does not expose customer details
in the link and never picks a different order if the ID no longer matches.

## Verification (synthetic only)

Run `node --test src/features/pos/onlineOrderHandoff.test.js` and `npm run check`.
In a fixture workspace, open an unpaid web order from Touch Sale while a cart is
active; verify the original bill is selected even outside the Today filter, the POS
tab stays open, and no checkout request is submitted. Close the original order
detail and verify it stays closed. Test a wrong-tenant, archived, closed, or missing
ID: no detail should open. Do not post a test sale/refund or change a genuine order.

## What is not counter collection

There is no authoritative persisted delivery-vs-pickup field in live AppHost
`public.orders`. The old status update does not settle payment. Treating a packed
delivery order as a counter pickup, editing the old order's payment fields directly,
or cloning it into a POS sale is not safe. A future collection flow needs a trusted
fulfillment indicator, confirmed unpaid/eligible amount after wallet and gateway
reconciliation, plus an order-locking, idempotent settlement transaction posting
tender/shift movement against the same original order. It must not deduct products
again or issue a second invoice. A racing duplicate (including a new request ID),
paid/online-gateway order, returned/delivered order, wrong store, unavailable shift,
and failed ledger write must be part of the acceptance tests.

Current returns intentionally reject split tender. Before enabling them, define
per-tender refund allocation and rounding, recoverable confirmation of separately
settled amount per original tender, and wallet / stored credit restoration semantics.
Cash refund must post to the operator's actual open shift once. External payment
records must be reconciled, not assumed to mean refunded. No changed refund behavior
ships in this handoff.
