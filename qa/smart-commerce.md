# Smart Commerce backend

App Studio → Shopping experience → Smart Commerce Tools has its own draft,
publish, reset and version history. Existing Studio design, Home layout,
checkout threshold, Combo Offers and discount tools remain the sources of truth
for their respective settings. No prices or existing published settings are
changed by the migration.

## Integration

* Read published settings with `read_smart_commerce(tenant, company)`.
  Use `smart_festival_at(config, timestamp)` for the active IST festival.
* `smart_catalog_search(tenant, company, query, limit)` expands exact
  synonym-group matches. `smart_related` and `smart_substitutes` return
  active, in-stock catalog IDs and names within the requested store.
  These are invoker functions and respect existing catalog permissions.
* `smart_buy_again(tenant, company)` uses the signed-in user's auth UID
  and existing order and item visibility. It never accepts a customer ID.
  Verify existing order RLS permits the intended customer reads.
* `smart_delivery_schedule(tenant, company, date)` returns weekly IST slots.
  A trusted checkout server can call `hold_smart_slot` with a generated UUID.
  Confirm with `finish_smart_slot` after the order succeeds, or release with
  its release flag on failure. Holds expire after ten minutes. These functions
  are restricted to service_role. Never put that key in the mobile app.
  Checkout must integrate the reservation lifecycle before slots can be
  promised to customers.
* The admin tool uses `manage_smart_commerce`. It requires an active admin or
  super admin for the same tenant and company. Revision checks prevent
  overwriting another administrator's changes. Restores load a draft.

Run `node qa/smart-commerce.test.mjs` for the isolated database tests.
The mobile app must consume these functions in a subsequent release.
