# Master status and Main Category safety (Step 3)

Master row status buttons use an actual boolean field, are labelled Activate/Deactivate and only report success after the returned row matches. Bulk status actions are hidden for mixed unsupported selections and no longer upsert rows. Other masters' delete behavior is not changed.

Item Main Category no longer exposes Delete, Delete All, or bulk status. Activate or Deactivate opens a scoped server preview with separate product and subcategory counts and up to eight names per group. The save checks that the preview still matches, flips **only** `is_active` and the timestamp, and never changes item/category links. Use the Inactive or All filter to reactivate later. Public storefront visibility can depend on its client data; product-level active flags are not changed. The server blocks direct browser DELETE and setting the main category's delete flag, including in stale admin tabs. No records are migrated or backfilled.

Apply only `master-category-safety.sql` after the prior staged steps on real AppHost, then deploy the same branch. Test script runs with synthetic data and never connects to AppHost. The actual production foreign keys for product/subcategory links use ON DELETE SET NULL, which is why the hard-delete path was removed.
