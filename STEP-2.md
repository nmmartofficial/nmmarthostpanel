# NM MART Step 2 | Database readiness

**Release on hold.** No live changes. The project reference in .env.example and src/dbSync.js matches AppHost. This package assumes Step 1 on c4626ba and does not include any database rows.

## Evidence

- AppHost has 35 recorded versions with SQL statements through 20261219173040. None of the local version IDs matches. This does not tell us which changes were applied manually. Eight files share 20261005. Four more are under tables/ and functions/. Some files redefine the same checkout and wallet functions.
- All 24 original SQL files are preserved under supabase/legacy-sql with a content inventory. The active migration directory is intentionally empty of SQL. This is a quarantine, not a replayable baseline. CI-style local tests reject new SQL during the hold. They cannot block a manual CLI deployment.
- supabase/verify-apphost.sql checks history names, versions, presence of statements, four relations and 16 function signatures. The read-only live query returned zero discrepancies. It does not compare function bodies, grants, financial behavior or restore integrity. Future history additions require review.
- One rollback checkpoint dated 2026-12-19 17:30:40 UTC has indexes, policies and functions sections. It is insufficient for restoring customer or order data. No backup schedule or PITR window was available through the connector. No Supabase staging branch was listed.

## Apply the local patch

From the Step 1 repository root run git apply --check /path/to/NM-MART-Step-2.patch and then git apply /path/to/NM-MART-Step-2.patch. Run npm test and npm run lint. The patch tracks moves. Copying files over old migrations would leave unsafe duplicates. To undo this local change before further edits, check and apply the same patch with git apply -R --check and git apply -R respectively.

## Required before enabling migrations

1. Verify the latest completed database backup or PITR range, UTC timestamp and retention for AppHost. Confirm the recovery point meets the business tolerance. Record a separate Storage object backup and verify sample files. Do not commit dumps or credentials.
2. Restore to an isolated staging project with outbound notifications, payment providers and scheduled jobs disabled. Record restore duration. Compare aligned snapshot counts and totals by store for orders, items, purchases, wallet and inventory. Confirm authentication and storage access using staging accounts. Never use production for this rehearsal.
3. Reconcile the 35 actual history entries against a reviewed schema export in a separate checkout. Check for manual drift, extension requirements, grants, policies and functions. Strip secrets before storing any SQL. Do not invent empty history files or mark the archive applied. Review dry-run output and prove a clean rebuild and staging upgrade agree. Do not use migration repair to silence drift.
4. Test synthetic checkout twice with the same retry key, held bills, partial returns, shift closing and purchases. Verify a single stock and wallet movement per operation and no partial writes on failure. Compare before and after totals. Replace the hold assertion with an approved history check only after these pass.
5. For release, record a new recovery point, reviewer, previous app build, rollback SQL and expected downtime. If reconciliation fails, stop writes and preserve logs. Revert the app only if schema-compatible. Validate the recovery copy and reconcile transactions since its timestamp before authorizing any production cutover. Never overwrite production as a test.

References: https://supabase.com/docs/guides/deployment/database-migrations and https://supabase.com/docs/guides/platform/backups
