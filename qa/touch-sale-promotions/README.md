# Touch Sale promotions and wallet

Combo pricing uses active `combo_offers` from the store. Complete sets qualify; the best single promotion wins. Checkout validates the promotion server-side and records the combo ID.

Wallet payment currently covers the full bill only. A saved active customer and prepaid wallet are required. The debit, bill and receipt are atomic and retries reuse the checkout key.

Wallet returns use Bill View and the existing refund queue. A manager claims the refund, then confirms Return to wallet. The credit is posted to the original wallet once. Split-wallet payments and refunds of split-funded bills remain unsupported.

Wallet top-ups and history remain in Wallet Master, with its existing authorized controls. Reward conversion remains in R To C and uses 100 points = ₹10. No top-up is a product sale.

The SQL fixtures are synthetic. Do not run test sales on the production database.
