# Customer Notification Center

Admin Studio queues campaigns against the same tenant and store scope as Studio. It
does not send a push from the browser. AppHost and any self-hosted target each
need the schema, worker and scheduler configured separately. The old sender and
admin order alert bell are unchanged. This feature is Android FCM only; only
Firebase request acceptance is counted, not receipt on a phone. Links are limited to
routes the existing Android push handlers already understand. Both all and selected
campaigns send only to customers with current explicit store-specific marketing
opt-in at dispatch. No customers begin opted in; order-alert preferences and Android
notification permission do not count as marketing consent. Recipient lookup only
returns opted-in customers connected to the current store.

The customer app can call `studio_promotional_preference` with `p_tenant`,
`p_company`, and optional `p_enabled`. Omitting the latter reads the signed-in
customer's preference; passing true or false writes only that caller's choice.
No customer UI may infer opt-in from existing order settings. This does not
change existing order notification paths or the legacy instant sender.

1. Apply qa/studio-notifications.sql to an isolated copy first. Confirm targeted customers are store-scoped and only active store admins can manage campaigns.
2. Deploy studio-notification-worker with legacy gateway JWT verification disabled; this worker requires its separate high-entropy STUDIO_NOTIFICATION_WORKER_SECRET. Configure that secret with the Edge Function's secure secret manager, along with the existing Firebase service-account configuration. Keep service and Firebase keys out of the browser.
3. In Vault, configure studio_notification_worker_url to the deployed HTTPS function URL and studio_notification_worker_secret to the same worker secret. Run qa/studio-notification-cron.sql to call it once per minute with pg_cron and pg_net. Do not enable this against production or real customer tokens during testing.
4. Rehearse a selected-customer campaign with a controlled Android device, cancellation and cross-store rejection. Verify the actual app handles the link, image support on the test device and recorded status before opening use to customers.

Workers atomically claim a campaign; campaigns over 200 device targets or interrupted
after claim go to Needs review instead of attempting unattended retries or partial
fan-out. Never resend an interrupted campaign without confirming what reached Firebase.
Pause new sends by unscheduling studio-notification-worker; retain campaign history.
