# Online COD item shortage review

Orders → order details → Cancel out-of-stock qty. Request a non-writing price preview, then confirm explicitly. An order revision check and row lock prevent stale/repeated writes. Item and order snapshots are adjusted together. Missing stock is not silently returned to saleable inventory. The originally quoted delivery charge is preserved, even when the order crosses the free-delivery threshold. Neither step sends a refund or contacts the customer. A private audit row records the actor, quantity and before/after snapshots.

The first rollout intentionally limits this to eligible unpaid online COD orders before dispatch. It excludes issued invoices, counter sales, prepaid payments, wallet payments, combos, coupons, other unreconciled bills and removal of the final unit. Review the whole order separately if no items can be fulfilled. Do not use the whole-order stock-restoration action as a shortage write-off.

## Verification
Run `node --test qa/order-item-shortage/shortage.test.mjs` with the repository dependencies. The fixture is a separate in-process PostgreSQL instance; do not test against a customer's order. Verify the feature in an isolated app build with `VITE_ENABLE_ORDER_ITEM_SHORTAGE=true`. Without the flag there is no button or RPC call.

## Release gate
This folder is not an auto-applied migration. Check the current deployed schema, payment and receipt rules, real order snapshots without personal data, the customer app/website refresh behavior, authenticated role visibility, browser interaction and SQL advisors before rollout. Review the missing-stock and customer notification procedures separately. Enable the UI only after the approved backend deployment. Rollback: disable the UI flag and revoke execution on the public RPC; preserve audit records and all already adjusted orders.
