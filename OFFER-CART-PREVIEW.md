# Offer Center: sample cart preview

Open Master → Offer Center → Sample Cart Preview. Enter 1–12 distinct barcodes with quantity 1–99. Choose a percentage or flat amount. The minimum and maximum discount are optional. The read-only calculation enforces store scope and uses current catalog prices.

Amounts are calculated in paise. A stock, HSN, GST or price failure blocks the preview. The draft discount cannot exceed its cap or the merchandise subtotal. This is not a saved offer, customer quote or final order total. It excludes delivery, stacking, existing combo savings and wallet or other credits.

App and website quotes use the same base merchandise formula, but their order flows remain separate: confirmed web checkout does not call the Android combo calculator. Neither checkout calls the preview RPC. Test quote and submit parity, delivery, existing combos, wallet and retries in isolation before enabling a shared promotion in checkout.
