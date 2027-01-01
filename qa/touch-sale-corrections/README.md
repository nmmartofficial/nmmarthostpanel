# Bill correction and exchange candidate

Use only on an isolated database after the original-bill returns, refund resolution and credit-tender migrations. No production migration is included in the panel build.

Bill View → Correct bill records a full return of an untouched eligible invoice with a mandatory reason. The original invoice remains unchanged. The refund is handled in the existing refund queue. A replacement is a new bill.

Bill View → Exchange items requires an active customer on the original bill. Select the returned quantities and record the reason. Issue store credit in the refund queue only with customer agreement. Redeem it on the replacement bill. The adjustment history links bills where that credit was used.

The existing return eligibility rules still apply. Split, udhaar and store-credit-funded bills need additional reversal support. GST credit notes and automatic replacement checkout are not implemented here. Verify tax treatment separately before rollout.

Run `node qa/touch-sale-refund-credit/refund-credit.test.mjs` for isolated correction, retry, exchange and credit linkage checks.
