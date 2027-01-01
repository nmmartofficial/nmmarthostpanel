# Customer credit staging

The ledger tracks customer credit limits, outstanding balances and recorded repayments separately from wallets and return credits. Only authorized managers can manage accounts. Full-bill customer credit uses the existing stable checkout request ID and recovery journal. Partial credit and mixed credit payments are not supported.

These SQL files are for an isolated test database. Review the existing checkout definition and database permissions before any production rollout. Apply the Touch Sale v2 setup and saved-pos-bills.sql first, then `credit-ledger.sql` and `credit-checkout.sql`. The checkout script stops if its expected function definition has changed. Do not run these scripts against production as a test.

Run `node qa/touch-sale-credit/credit.test.mjs` from the admin project to test with the local PGlite fixture. The tests cover limits, replay, recovery status and abandonment, invoice retrieval, repayment, rollback and store isolation. Run `node --test src/utils/pos/customerCredit.test.js` for client payment and receipt checks.

Select a customer in Touch Sale, open Payment and choose Customer udhaar to charge the full bill. The manager ledger is under Touch Sale Reports. Both require the reviewed database functions. Credit is shown separately from collections in reports and receipts. Repayments recorded here do not verify external bank transfers. Test the complete flow in a staging deployment before enabling production use.
