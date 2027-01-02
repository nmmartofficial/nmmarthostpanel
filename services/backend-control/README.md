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

## Admin panel

The App Studio **Backend servers** tool shows Cloud and Self-hosted gateway health,
configured origins, the last check time and missing setup components. Configure
`VITE_BACKEND_CONTROL_URL` with the gateway HTTPS origin in the admin deployment.
The gateway's `/control/status` and `/control/switch` routes require an allowlisted
administrator token. Public keys and server credentials stay on the gateway.

The switch button is available only when the gateway is enabled. It requires a
reason and confirmation, and the coordinator must independently verify the
promotion. This tool does not copy data. Existing clients that directly use the
cloud URL continue to do so until separately migrated to the gateway. The status
shown is the gateway's route, not proof that every client uses it.

## Container preparation

`Dockerfile` and `compose.yaml` package the gateway without enabling live routing.
Copy `gateway-config.example` to `.env` on the gateway host and fill in the
verified addresses and credentials privately. The example standby address is a
candidate and must be verified against the intended Docker instance. The compose
file binds port 8080 to loopback only; use a trusted HTTPS reverse proxy for
administrative access. For a pinned JWKS file, mount it read-only and set
`CONTROL_JWKS_FILE` to its container path. Keep `.env` out of version control.

Build and start with `docker compose up -d --build` from this directory after
configuration. `/healthz` checks process liveness only. Use the authenticated
admin tool for upstream status. Leave `GATEWAY_ENABLED=false` until the separate
replication coordinator and client migration have been verified. The container
does not implement the coordinator or synchronize databases.

## Catalog publishing contract

The admin tool requests catalog changes to Cloud, Self, or both through a
trusted coordinator. It does not directly write to either database. The
coordinator must implement authenticated `POST /catalog/read` and
`POST /catalog/write` before publishing can work. Read accepts `table` and
`recordId` and returns `record` and an opaque `revision` covering both servers.
For a new record return an empty record and an absence revision only after
checking both servers.

Write receives `table`, `recordId`, `destination`, `revision`, `patch`,
`operationId`, and `actor`. Enforce per-table field allowlists, database
constraints, administrator authorization, revision checks and a durable
idempotency journal. Use stable IDs for new records. Never write to a fenced
server or independently modify the standby of a one-way replication stream.
Route changes through the authoritative writer and replication where appropriate.
Reject unsafe single-server requests with HTTP 409. For `both`, return
`status: committed`, the same `operationId`, and
`verifiedDestinations: ["primary", "standby"]` only after both are verified.
An interrupted operation must be resumable with the same ID. Do not expose
payment, order, auth or balance tables through this generic publishing path.
The coordinator is not included in this repository.
