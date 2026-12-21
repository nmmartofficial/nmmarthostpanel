> Historical Step 2 plan. Studio 3–4 supersedes the setup below. The combined SQL has already been applied to AppHost. Do not reapply. Customer app integration is deferred.

# Studio 02 — configuration and rollout

Apply the two source overlays to the matching repositories in STUDIO-01.md. Neither deployment nor database changes happen when extracting the archive.

1. On a disposable staging copy verify companies and admin_users have matching active status, is_active flags, linked auth IDs and company codes. Review grants and take a backup. Apply qa/studio-config.sql once via a trusted migration connection. This is independent of the POS migration queue.
2. Build admin against staging. In Company Configuration open App Studio as an active admin or super_admin. Use Save notice separately from the surrounding settings form. Verify a stale second tab must reload. Reload discards local edits.
3. Set VITE_STUDIO_TENANT_ID to the matching companies.id and VITE_STUDIO_COMPANY_CODE to the exact company_code in the appmart build environment, alongside the same staging Supabase project URL and publishable key. Never ship privileged keys. Verify the catalog belongs to this store. Missing mapping disables Studio.
4. Run npm run build in appmart, then test an Android staging bundle. Confirm the static notice below the header on home, foreground refresh, hide and offline fallback. Verify a second store stays unchanged. Check narrow screens with Hindi text. Only after approval and staging verification repeat for production and distribute a compatible app release.
5. To roll back, disable the notice or restore prior clients first. Keep settings for recovery. Removing access to the RPC disables reads on next refresh.

All notice text is public, including disabled text. Avoid private data. Saves are immediate, with no draft queue. Home checks on mount, visibility return and every 60 seconds while visible. Invalid responses and request failures hide the notice. This is not a guaranteed emergency delivery channel. Version 1 only supports a static notice. Layout controls and scrolling remain separate work.
