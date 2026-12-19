# NM MART reporting changes

The dashboard and analytics use the configured company timezone. Missing or unsupported zones fall back to Asia/Kolkata. Sales are assigned to the order creation date and include eligible paid orders only. Payment method totals include a separate unspecified group. The seven-day chart includes today. Paid revenue covers all loaded paid sales, while category sales use the existing rolling 30-day item feed. Delivery customer counts never fall back to the users table.

Financial reports use Monday as the start of the week and April as the start of the Indian financial year. Monthly buckets keep years, zero activity and negative adjustments. Purchases use creation date with invoice date as fallback. Expenses prefer the ledger date. The period balance remains sales less purchases and expenses. It does not calculate inventory cost of goods sold or reconcile partial refunds.

Unknown inventory is separate from zero inventory. Stock alerts respect explicit zero thresholds, show totals, and expand beyond the three-row preview.

A failed required refresh blocks the affected report including its export controls until recovery. Retry requests a full refresh. This does not provide a transactionally consistent server snapshot across tables.

Run npm run check. Verify store-specific totals with an approved staging ledger before release. Steps 2 and 3 still require the backup, staging and permission checks described in their notes.
