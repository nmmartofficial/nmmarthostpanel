# Backend control gateway

This is a staging implementation. It is not connected to either production server.
The current app still talks directly to Supabase. Deploying the admin UI alone
does not change routing or replicate data.

## Requirements before enabling

Run the gateway on an independently available HTTPS host. Both upstreams must
have compatible Supabase APIs, auth signing/issuer settings, database schema,
RLS, storage and Edge Functions. Existing direct clients and background writers
must be migrated or fenced. Test payments, webhooks, sessions and idempotency
in staging. Use a separate trusted coordinator to manage replication and fencing.
The gateway does not create replication or fence PostgreSQL itself.

Environment variables

- `PRIMARY_URL`, `STANDBY_URL` — fixed upstream origins, HTTPS except loopback.
- `PRIMARY_PUBLIC_KEY`, `STANDBY_PUBLIC_KEY` — public client keys.
- `CONTROL_ADMIN_ORIGIN` — exact HTTPS admin origin.
- `CONTROL_JWT_ISSUER`, `CONTROL_ADMIN_IDS` — expected issuer and comma-separated
  administrator subject IDs. Tokens must have the authenticated audience and role.
- `CONTROL_JWKS_FILE` — pinned public JWKS file, or `CONTROL_JWT_SECRET` for a
  legacy HS256 issuer. Keep secrets on the server. Rotate pinned keys securely.
- `SWITCH_COORDINATOR_URL`, `COORDINATOR_TOKEN` — trusted coordinator origin and
  server-side bearer credential.
- `CONTROL_STATE_DIR` — persistent private directory on the gateway host.
- `GATEWAY_ENABLED=true` — explicitly enable routing after staging verification.
- `HOST`, `PORT` — default 127.0.0.1:8080; terminate TLS at a trusted proxy.

The admin build uses `VITE_BACKEND_CONTROL_URL` for the gateway HTTPS origin.
No service-role key or coordinator credential belongs in the browser.

## Coordinator contract

The gateway sends an authenticated POST to `/switch` with `from`, `to` and a
unique `operationId`. The coordinator must be idempotent for that ID. It must
actually fence the old database writer, reconcile/drain payments and orders,
confirm replication has caught up, and verify target auth and storage before
returning the same identifiers and true values for `oldWriterFenced`,
`targetWritable`, `replicationCaughtUp`, `inFlightDrained` and
`authAndStorageReady`. Do not return these flags based on HTTP health alone.
The gateway pauses traffic during the operation. On failure it remains paused;
investigate and retry the same target with the same operation ID. Never delete
the state file to recover a partially completed promotion.

Run `npm test` in this directory for isolated checks. A reachable health endpoint
alone does not establish replication readiness. No automatic promotion is enabled.
