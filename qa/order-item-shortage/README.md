# Online COD item shortage review

Orders → order details → Cancel out-of-stock qty. Request a non-writing price preview, then confirm explicitly. An order revision check and row lock prevent stale/repeated writes. Item and order snapshots are adjusted together. Missing stock is not silently returned to saleable inventory. The originally quoted delivery charge is preserved, even when the order crosses the free-delivery threshold. Neither step sends a refund or contacts the customer. A private audit row records the actor, quantity and before/after snapshots.

The first rollout intentionally limits this to eligible unpaid online COD orders before dispatch. It excludes issued invoices, counter sales, prepaid payments, wallet payments, combos, coupons, other unreconciled bills and removal of the final unit. Review the whole order separately if no items can be fulfilled. Do not use the whole-order stock-restoration action as a shortage write-off.

## Verification
Run `node --test qa/order-item-shortage/shortage.test.mjs` with the repository dependencies. The fixture is a separate in-process PostgreSQL instance; do not test against a customer's order. Verify the feature in an isolated app build for NMM001. The feature defaults on only for NMM001; `VITE_ENABLE_ORDER_ITEM_SHORTAGE=false` hides it. The database independently enforces the same store scope.

## Release gate
This folder contains the reviewed SQL for the tracked NM Mart migration, not an auto-applied file. Check the current deployed schema, payment and receipt rules, real order snapshots without personal data, the customer app/website refresh behavior, authenticated role visibility, browser interaction and SQL advisors before rollout. Review the missing-stock and customer notification procedures separately. Enable the UI only after the approved backend deployment. Rollback: disable the UI flag and revoke execution on the public RPC; preserve audit records and all already adjusted orders.

## NMM001 rollout checks
The live registration was verified without cancelling an order: authenticated execution only, anonymous execution denied, private audit table inaccessible from client roles and initially empty. Its RLS intentionally has no client policies. Isolated PostgreSQL and the offline browser interaction were checked against the selected-item flow before enabling the panel action.

The Orders list uses the restricted readable_orders view. The button must not depend on private checkout fields absent from that view. Preview validates the actual order on the server before confirmation, and confirmation checks the saved revision again.
