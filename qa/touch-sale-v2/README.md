# Touch Sale 1–2 release candidate
This branch is not a production rollout. Held-cart protection is already deployed independently.
The single migration is touch-sale-checkout-and-shifts-v2.sql; it must not be applied piecemeal or combined with abandoned legacy SQL. It adapts cashier shifts to bigint, refuses nonempty shift history, and creates separate private atomic pricing and settlement paths instead of changing unrelated public checkout.
Run npm run check, then node qa/touch-sale-v2/checkout-v2.test.mjs. This suite uses synthetic data and read-only DB definitions with external notification/audit delivery disabled.
Before activation, repeat the migration on an isolated current AppHost schema, including actual audit/bell triggers with outbound sends disabled. Test independent sessions with the same checkout key, a race between retry and abandon, and a failed payment write. Confirm one saved order, one set of ledger writes, stock decremented once, correct shift cash totals, and existing customer/legacy checkout untouched. Verify a manually reconciled cashier workflow and receipt printer with test credentials, not a real sale.
Do not roll out to main before the above checks pass. AppHost production has not been migrated by this candidate.

The branch requires VITE_TOUCH_SALE_V2_ENABLED=true for checkout/shift/override operations. Leave it unset in all previews until the verified backend migration and controlled release.
