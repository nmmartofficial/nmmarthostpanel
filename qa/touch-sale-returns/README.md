# Touch Sale: original-bill returns
Apply only the targeted SQL in this directory to AppHost. Apply partial-returns.sql first, then return-report.sql. Do not replay legacy SQL or migrations.
Bill View → Return items is restricted server-side to the store's active managers/admins.
The first release accepts single-tender, reconciled counter receipts. Split/unknown tenders, unsupported taxes or charges, and inconsistent totals are rejected. Returns preserve the paid bill and create a separate accepted return and, when nonzero, a pending refund request. No funds are moved, credit notes are not issued, and the shift cash is not changed. Resalable stock is opt-in per item, with damages never restocked. No online checkout changes.
Run `node qa/touch-sale-returns/partial-returns.test.mjs` and `npm run check`. The SQL fixture uses a synthetic database, never live orders.

Reporting subtracts accepted counter returns on their IST acceptance date and shows pending amounts separately. The stock tab is unchanged.
