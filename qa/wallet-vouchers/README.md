# Wallet vouchers: Transaction → Save / Save & Print

This change replaces the unchecked per-line wallet update loop with one authenticated AppHost RPC and one immutable voucher. Existing Wallet Master and wallet transactions are not migrated or rewritten. The old Transaction list was a wallet-movement view (not saved vouchers); use Wallet Master to review those historic movements. Voucher history supports date range, pagination and reprint across reloads.

* Only an active company Super Admin can save/list, aligned with the existing wallet adjustment RPC. Receipt credits wallets. Payment debits wallets. Cash/Bank is an accounting label, not a transfer. Journal and Contra are intentionally unavailable; the old screen treated both as wallet debits without those accounting semantics.
* The voucher date is stored independently of the actual posting time. Use Wallet Master for the actual ledger date. All lines post together or roll back; the existing wallet ledger records the common WV number as the reason, while full remarks are stored with the voucher. No existing schema or permissions were changed.
* Per-tab recovery stores the request ID, not the customer or money details. On uncertain outcomes use Check or Close if unsaved; Close records a tombstone against a delayed request. Reprint never saves or transfers anything.
* Save & Print uses the browser print dialog after confirmation, with print-only voucher markup. It does not assert that paper printed. If the dialog is blocked, print the confirmed voucher through History. Does not change RETSOL/POS printing.

## Verify and release

1. Review and apply only `wallet-vouchers.sql` against the intended AppHost. It assumes the existing `nm_settlement` private schema and `admin_adjust_wallet_atomic(bigint,bigint,text,numeric,text,text)`. Never replay unrelated legacy SQL. Check function grants and private table access after applying; do not post a dummy live voucher.
2. Deploy the corresponding frontend. Without the RPC, the frontend does not fall back to partial changes. An older already-open browser tab should be refreshed after release.
3. Local proof: `node --test qa/wallet-vouchers/wallet-vouchers.test.mjs`; `npm run check`. The wallet fixture uses the project's existing wallet function with synthetic records; no external database connection.
