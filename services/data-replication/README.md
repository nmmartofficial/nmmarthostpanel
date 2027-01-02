# Cloud → Self replication staging

This worker is a conservative application-data synchronizer. It is not a full
Supabase server clone or a production failover coordinator. Run it read-only
first. It never deletes target rows or files. Existing divergent rows and files
are reported for review. It does not synchronize live sessions, JWT keys,
infrastructure schemas, sequences, schema migrations or Edge deployments.

## Prepare on the backend host

1. Copy `config.example` to `.env` and `policy.example.json` to `policy.json`.
   Set the source and target PostgreSQL connection URLs privately. Remote
   connections require verified TLS. Restrict source credentials to read-only.
2. Leave `SYNC_APPLY=false`. Set `SYNC_SCHEMAS` to the application schemas
   actually present on both systems. The default excludes Auth and Storage.
   Review table results, schema differences, cycles and conflicts. Database
   snapshots are per table, not a transactionally consistent whole-database cut.
3. Storage checking is optional. Set `SYNC_STORAGE_ENABLED=true`, both HTTPS
   Supabase origins and server-only storage credentials. Buckets must already
   exist with matching visibility. The worker checks bytes and copies only
   missing objects in explicitly approved buckets. Changed existing files
   require review. Files over `SYNC_MAX_FILE_BYTES` are reported as errors.
4. Review target triggers, external side effects, schema compatibility, foreign
   keys and data ownership before approving individual tables in policy.json:
   `{"tables":{"public.products":{"reviewed":true}}}`. A first matching
   row establishes a baseline. Subsequent updates require the target to still
   match that baseline. Other differences are conflicts. Tables without primary
   keys or with cyclic dependencies need a schema-specific migration plan.
5. Only after review set `SYNC_APPLY=true` and list approved storage bucket IDs
   in `SYNC_STORAGE_BUCKETS`. A single authoritative writer is required. Do not
   use this worker for bidirectional writes or enable it against a live writer
   without reviewing triggers and reconciliation for financial records.

Run `docker compose up -d --build` in this directory. The scheduler runs one
cycle at a time, then waits `SYNC_INTERVAL_SECONDS`. Exit 2 means incomplete or
conflicting data; exit 1 means configuration/connection failure. Logs contain
counts and hashed keys, not row contents. Status is written to the private
`nm-replication-status` volume. Start the gateway with its optional
`compose.sync-status.yaml` override to show that status in App Studio.

## Before any production switch

This worker does not establish full transactional replication. Implement and
verify the separate coordinator described in `../backend-control/README.md`.
It must fence all writers, handle deletes and sequence positions, drain payment
and order operations, and reconcile against the final source position. Review
Auth identity migration and signing/issuer compatibility separately. Existing
sessions are not transferable merely by copying auth rows. Verify storage,
Edge Functions, webhooks, RLS and real login in staging. Keep
`GATEWAY_ENABLED=false` until these checks pass. No live cutover is performed
by these files.

The app supports opt-in `VITE_NM_GATEWAY_URL` and
`VITE_NM_GATEWAY_PUBLIC_KEY` at build time. Leave both unset for the existing
Cloud connection. Public storage object URLs from the configured Cloud project
can be rebased through the gateway. Signed URLs and third-party URLs remain
unchanged. Gateway authentication and cross-server sessions must be verified
before building a production release.
