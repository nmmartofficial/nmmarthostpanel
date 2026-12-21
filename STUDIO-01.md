# App Management Studio 01 — audit and storage plan

Reviewed admin 56ccbd4 and Android source appmart 83694f7. The older website snapshot is outside this release.

- AppConfigView → MobileHomeSettings → mobileLayout.js stores section order and hidden items under home_config.mobile_home_v1 through save_mobile_home. Keep that contract intact. The Android home shell in mobile-app/src/MobileApp.tsx does not read this key. A later layout adapter must map actual sections before promising drag-and-drop changes.
- Admin app_config.value is text and home_config.value is JSONB. Both carry tenant_id and company_code. Never export either entire settings collection to the public client.
- Android uses src/lib/supabase/client.ts with an AppHost fallback. Catalog and banner loading do not establish a reliable active store for Studio. Require an explicit build mapping for each single-store app. A future store switcher must remount with the new mapping. Verify catalog ownership separately before rollout.
- New public display contract v1 starts with optional home notice text and visibility. One row per company with matching tenant ID, monotonic revision, active company check, public read RPC and authenticated linked admin writes. Empty state is revision zero. Stale saves must fail. Keep credentials, pricing and checkout rules outside this contract.
- Test invalid and missing data, isolation, simultaneous edits, offline behavior and old-client compatibility. Stage SQL independently of outstanding admin migrations. Verify backup, permissions and real device behavior before release. Future steps cover theme, shapes, scrolling, scheduling and publishing history.
