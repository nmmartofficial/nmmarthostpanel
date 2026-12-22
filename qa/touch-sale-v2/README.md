# Touch Sale 1–2 release candidate
This branch is not a production rollout. Held-cart protection is already deployed independently.
The single migration is touch-sale-checkout-and-shifts-v2.sql; it must not be applied piecemeal or combined with abandoned legacy SQL. It adapts cashier shifts to bigint, refuses nonempty shift history, and creates separate private atomic pricing and settlement paths instead of changing unrelated public checkout.
Run npm run check, then node qa/touch-sale-v2/checkout-v2.test.mjs. This suite uses synthetic data and read-only DB definitions with external notification/audit delivery disabled.
Before activation, repeat the migration on an isolated current AppHost schema, including actual audit/bell triggers with outbound sends disabled. Test independent sessions with the same checkout key, a race between retry and abandon, and a failed payment write. Confirm one saved order, one set of ledger writes, stock decremented once, correct shift cash totals, and existing customer/legacy checkout untouched. Verify a manually reconciled cashier workflow and receipt printer with test credentials, not a real sale.
Do not roll out to main before the above checks pass. AppHost production has not been migrated by this candidate.

The release uses the authenticated backend readiness RPC instead of a Vercel feature flag.

Production release candidate must include pos-v2-default-off-gate.sql in the same migration transaction. Admin reads pos_v2_ready for the authorized tenant. Enable checkout only after verified deployment; keep overrides disabled pending explicit policy review. Existing saved receipt recovery remains available with checkout disabled. No special Vercel environment variable required.

Isolated hosted test result: independent PostgreSQL sessions overlapped during same-key submission and abandon-versus-submit. Both duplicate calls returned the same order ID, only one payment and stock write committed, and cancel-before-sale rejected the late sale. Real DB-only audit/bell hooks ran with network sends replaced by local sentinels; one history and bell event per new bill, zero customer pushes. Backend gate off denied fresh sale and retained confirmed receipt replay.
