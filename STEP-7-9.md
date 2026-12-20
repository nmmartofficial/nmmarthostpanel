# Web release checks

These steps follow the remaining pagination, homepage and mobile findings in the audit.

## 7. Store data

Generic lists use the declared primary key to resolve ties. Catalog baseline, delta reads and generic lists continue until an empty range or the requested limit. This can add one request to an unbounded read. Offset pagination assumes a stable dataset. Concurrent writes can still move rows between pages. The offline adapter test uses 2,501 rows with identical timestamps and a 400-row server cap.

## 8. Public routes

Load the authenticated shell and invoice pages on demand. Inspect the production home route with a fresh browser, confirm the App, spreadsheet and PDF bundles are absent, and navigate to login. Check direct links to public invoices and authorized reports with staging fixtures before treating their data as verified.

## 9. Mobile web

The web manifest points to the HTTPS Android app route and uses branded 192 and 512 PNGs. The reset worker only removes named obsolete NM MART caches. Android builds use the platform wrapper through npm run android:apk. Web deployment does not distribute a new APK. Verify Android SDK availability, app resume and notifications on a test device separately.

Run npm run check, compare the remote main SHA with the tested commit and confirm both Vercel checks. Verify the production origin serves the new icon manifest and login route. No SQL migration is included in this release.
