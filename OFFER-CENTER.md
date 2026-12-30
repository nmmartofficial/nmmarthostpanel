# Offer Center (admin)
Open Master → Offer Center (existing /offers-master URL). Coupon Master, Combo Offers, Offer Master and App Studio Flash Sale use their existing editors and permissions. No records were copied or published when adding this screen.

The read-only admin_offer_center_summary RPC uses tenant and company scope and the existing store administrator check. The counts come from coupons, combo_offers and offers_master. “In date window” describes the stored enable flag/date window and, for coupons, the global usage limit; it does not mean a customer, basket or channel is eligible. Flash Sale opens its existing App Studio configuration rather than creating another pricing rule.

No shared checkout promotion engine or new customer-facing offer type is enabled by this change. Website bundles stored separately from combo_offers are not included in the combo count. Existing app, web and POS price calculations are unchanged.
