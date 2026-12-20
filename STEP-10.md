# Step 10 — Offline browser regression checks

Run from the repository root on Linux with Python Playwright and Chromium at /usr/bin/chromium. The test build uses an invalid host, a synthetic key and no realtime subscription. Keep it separate from the deployable dist directory.

```sh
npm run check
VITE_SUPABASE_URL=https://fixture.invalid VITE_SUPABASE_ANON_KEY=offline-synthetic-test-key-only VITE_SUPABASE_REALTIME_ENABLED=false node_modules/.bin/vite build --outDir /tmp/nm-e2e10 --minify esbuild
python e2e/store.py
```

The browser intercepts requests locally. At widths 390 and 1366 it opens home, signs in with a simulated account, opens the dashboard and scans Coffee into POS. It simulates unavailable product reads on Stock Alerts, retries, filters items and prepares a purchase. It rejects overpayment and checks the balance in one outgoing simulated purchase request.

This does not settle a POS bill or establish real authentication, tenant isolation, database persistence, rollback, refund, stock movement or hardware behavior. Rehearse these with authorized staging fixtures before relying on them. No production changes are made by this test.
