> Historical checkpoint. See TOUCH-SALE-PROGRESS.md for current development status.

# Touch Sale — Steps 15–20

## Local checkpoint

| Step | Status | Evidence / remaining work |
| --- | --- | --- |
| 15 | Existing, partially verified | Reward conversion, cashier closing, safe exit and shift tests exist. Physical receipt and live cashier verification remain. |
| 16 | Pending | Ordinary customer credit requires an approved atomic debt ledger, limit enforcement, repayment and reversal workflow. Existing wallet and return credit must remain separate. No live financial changes made. |
| 17 | Partial | Existing stock and GST checks remain in place. HSN report uses saved line snapshots. Bill reconciliation checks saved totals, GST and discounts and flags missing data. Historical cost and margin snapshots remain unavailable. |
| 18 | Partial | Added bill, hour, day, month/year, item, HSN/GST, discount and reconciled tender reports for paid counter bills. Existing stock, closing and returns reports remain available. Brand/category, credit, channel, profit and further reports remain pending. |
| 19 | Partial | Added CSV, JSON, Excel, PDF and print for the new ledger. Access is limited in the UI and bill data is fetched through the existing server-authorized bill RPCs. Broader report permission and export verification remains. |
| 20 | Blocked | Local lint and build passed. Full test run had two pre-existing failures: order status confirmation assertion and pending migration-history hold. Production migration, deployment, device and financial tests were not performed. |

## Usage

Open Touch Sale Reports and choose **Bill / HSN Ledger** as an admin or manager.
Select an India-time date range and a report. Select a bill number to see its saved lines.
Use **Bill reconciliation** to identify mismatches or incomplete historical bills.
Exports use the current filter. Missing snapshots and unreconciled tenders are marked
unavailable. Returns are reported on acceptance in Daily Closing.

## Release safety

No production SQL, sales, stock, wallet or credit records were changed.
The ledger uses existing authorized read-only RPCs. Its per-bill reads can be slow
for large periods; verify performance before a wide release. Reconcile migration
history and resolve the two failing tests before a production release.
Rollback the four changed source files through Git after preserving any later edits.
