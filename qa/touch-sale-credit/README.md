# Customer credit staging

The ledger tracks customer credit limits, outstanding balances and recorded repayments separately from wallets and return credits. Only authorized managers can manage accounts. Checkout requests use a stable request ID to prevent duplicate sales.

These SQL files are for an isolated test database. Review the existing checkout definition and database permissions before any production rollout. Apply `credit-ledger.sql` before `credit-checkout.sql`, after the required Touch Sale v2 setup. The checkout script stops if its expected function definition has changed.

Run `node qa/touch-sale-credit/credit.test.mjs` from the admin project to test with the local PGlite fixture. The tests cover limits, replay, repayment, rollback and store isolation.

The manager ledger screen requires the database functions. The POS payment screen, credit receipt and recovery flow still need integration and end-to-end testing before credit sales can be enabled. Repayments recorded here do not verify external bank transfers.
