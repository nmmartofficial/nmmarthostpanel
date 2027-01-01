# Touch Sale development tracker

Development branch only. No new live SQL or production transactions were run in this iteration.
The older STEP documents retain their original checkpoints.

| Steps | Current state | Notes |
| --- | --- | --- |
| 02–05 | Existing implementation | Touch layout, product selection, search and stock checks. Device acceptance remains. |
| 06–10 | Existing / review | Customer registration, lookup, history and credit profile exist. Review unique account-number coverage. |
| 11–15 | Existing / review | Fiscal numbering, cart, pricing, holds and saved bill search have separate candidates and checks. |
| 16 | Candidate / partial | Full eligible bill correction via audited return and reason. GST credit notes and credit-funded corrections remain pending. See qa/touch-sale-corrections. |
| 17 | Candidate / partial | Exchange via customer store credit, with replacement bill linkage. Split and credit-funded returns still need dedicated reversal support. |
| 18 | Existing / review | Save, print, preview and saved-bill reprint exist. Physical printer acceptance remains. |
| 19–22 | Candidate | Cash, UPI, card and split flows exist. Manual digital reference capture and scoped lookup require payment-references.sql. Provider verification is separate. |
| 23 | Candidate | Full credit is available with the earlier credit setup. Partial credit requires partial-credit.sql after that setup. |
| 24 | Panel implemented | Credit limits, outstanding balances, collection history, pagination and printable collection receipts. Recorded collection is not bank verification. |
| 25 | Implemented / limited | Customer wallet full-payment checkout, manager-claimed wallet refunds, wallet ledger and existing Wallet Master top-ups/history. Wallet split tender remains unsupported. |
| 26 | Implemented / limited | Coupon and offer selection compares eligible combo discounts on client and server. One best promotion per bill. Existing reward conversion uses 100 points = ₹10 wallet credit. |
| 27 | Candidate / tested locally | Existing atomic checkout plus guarded final stock movement reconciliation. Live deployment and acceptance pending. |
| 28 | Candidate / tested locally | Explicit sellable, damaged and discard return dispositions and a manager stock audit. Correction/exchange disposition classification remains pending. |
| 29 | Partial candidate / tested locally | Tax master validation and HSN tax breakdown with recorded CGST, SGST and IGST where supply type is known. Nonzero cess is blocked pending its calculation contract. Inter-state checkout and tax acceptance remain pending. |
| 30 | Candidate / tested locally | Private sale-time cost snapshots, admin-confirmed tax-exclusive unit cost, and gross margin/COGS reporting for verified sales before returns. Historical costs and net returns adjustments are not backfilled. |
| 31 | Candidate / tested locally | Exact scoped cashier close retries; opening, movements and counted variance verified in fixtures. |
| 32 | Candidate / tested locally | Website, Android RPC and POS last-unit stock and exact replay tested in all three sequential orders, including one wallet debit; online rows excluded from counter summary. Current Android build, deployed AppHost definitions and safe live acceptance remain unverified. |
| 33 | Candidate / tested locally | Separate Touch Sale Reports shows hour, day, month and calendar year in IST. Yearly returns use non-overlapping monthly reads and withhold net totals if coverage is incomplete. Hourly rows show gross billed sales only; accepted returns have verified day totals. |
| 34 | Candidate / tested locally | Product rows use stable IDs and saved barcode, quantities and amounts. Brand/category/subcategory rows drill down to products with current Product Master classifications. Unknown and unavailable mappings stay visible; historical classification snapshots are not fabricated. |
| 35 | Candidate / tested locally | Reconciled tender totals, one count per bill mode, and separate split-bill details. Cash excludes change; Wallet, Return Store Credit and Udhaar stay separate. Missing or mismatched settlement remains unverified. |
| 36 | Release candidate | Customer recovery by IST date and tender from scoped existing credit ledger. Repayments are not new sales. |
| 37 | Release candidate / limited | Read-only accepted returns and pending refunds, and saved offer/combo/coupon evidence, alongside existing GST/HSN, stock and verified pre-return gross profit. Fiscal posting and missing historical costs are not inferred. |
| 38 | Release candidate | CSV, Excel, PDF, print and internal JSON for recovery, returns, offer, tax, cost and complete stock audit views. GST JSON is not a portal filing. |
| 39 | Regression and boundaries | Required suites cover checkout isolation, report scopes, amounts, export escaping and rejection of incomplete coverage. Authenticated production device and financial acceptance are separate. |
| 40 | Release gates | Read-only Admin reporting and finance/stock changes have separate release decisions. The production backup requires a proven isolated restore before financial/schema release. See qa/touch-sale-release.md. |

## Candidate SQL order

The earlier Touch Sale v2, saved-bill and credit setup are prerequisites.
Review and rehearse partial-credit.sql, payment-references.sql and sale-line-snapshots.sql in that order on an isolated database.
Correction/exchange candidate requires the existing partial returns, refund-resolution and credit-tender migrations, followed by qa/touch-sale-corrections/correction-exchange.sql.
They are not automatically deployed. Do not use production sales as a test.

Stock audit candidate `qa/touch-sale-stock-audit/stock-audit.sql` requires the existing checkout and return migrations and the reviewed checkout function baseline. Apply it before deploying the corresponding panel changes. It fails closed if the checkout baseline differs. Damaged and discarded ordinary returns are recorded without increasing saleable stock. Existing correction/exchange flows retain their original restock handling.

Tax and cost candidate `qa/touch-sale-tax-cost/tax-cost.sql` requires the sale-line snapshots and private product cost migrations. Review on staging before panel deployment. Admins must confirm tax-exclusive unit costs for future sales. Changes to master costs invalidate confirmation. Existing sales are unchanged. Cess-bearing products require a separately approved calculation model before checkout can support them.
