# Customer experience · Studio tools 11–15
Base admin commit: 23568d0690ef5a236c76afa632b425fdbf43a848.

Open **App Config → App Studio → Studio tools → Customer experience**.
- **Flash Sale** takes the ID of an existing eligible discounted product and an India-time window. Start is inclusive and end exclusive. The tool only displays a countdown; actual prices remain with the existing product/checkout rules. Confirm the underlying offer ends at the same time.
- **Floating Button** supports WhatsApp, Call and Customer Support with position, page scope, size and color.
- **Customer Notification Center** is deliberately separate from draft/publish; see STUDIO-NOTIFICATIONS.md. Never turn on a scheduler against real devices for rehearsal.
- **App Text Manager** provides English and Hindi overrides with defaults when blank.
- **Custom Page Builder** supports text, images, banners, product links and action buttons; drag to reorder, or use the move buttons. Pages are published under /pages/:slug. Hidden pages are removed from the general public payload.

## Admin-panel-only rollout
This change targets the original Supabase Cloud AppHost project. Leave the website, Android app and self-hosted backend untouched. These admin tools manage configuration; they do not add rendering to an existing customer build. A flash-sale schedule does not change checkout pricing.

Release only after the AppHost database release checks in STEP-2.md are satisfied. Apply qa/studio-engagement.sql after the previous Studio migrations, followed by qa/studio-notifications.sql. The existing RPC signatures, draft/publish path and tenant checks are preserved. Do not apply archived SQL. Verify the deployed admin is configured for AppHost before testing save and reload against the live backend.

Leave the notification worker and cron disabled in this rollout. Customer campaigns require a separately verified sender, consent and a controlled test device. Do not send real campaigns as a test.
