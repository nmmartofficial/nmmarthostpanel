# Step 5 | POS billing and checkout

Base commit 558a63c on codex/nm-mart-steps-1-4. The incremental ZIP replaces only the listed project files and adds a test. Use either the incremental files or the full project. Install locked dependencies with npm ci and run npm run check.

## Behavior

- Decimal arithmetic for bill totals and inclusive GST. Allocate discounts after promotions, carrying the remaining paise to the last eligible line. Reject unallocated amounts and inconsistent promotion totals. Do not add delivery charges to product GST.
- Reject malformed amounts, duplicate product lines, overlapping manual discount modes, invalid discounts, and tenders with sub-paisa values. Cash can generate change. Combined UPI and card amounts cannot exceed the amount due.
- Maintain one client transaction key across retries in a mounted checkout. After an order ID is confirmed, keep submission locked until receipt closure even if subsequent UI work fails. Clear previous customer, tender, points, delivery and discount inputs when resetting a bill. Prevent checkout while resuming a held sale.
- Payment dialogs and sidebar explain invalid billing inputs. No schema or payment provider changes.

## Verification

Lint, 48 test files and the production build passed. An additional local sweep of 2,000 synthetic carts reconciled line discounts, GST, taxable values and totals. A Chromium mock harness exercised the POS state and clear action with a sample customer, mixed tender, change and a delivery charge.

## Before release

Use isolated staging for two simultaneous tills, a connection drop after server commit, reload during retry, actual payment reconciliation, stock movements, saved receipt and printer verification. The client key is not persisted across reloads. If the status of a payment is uncertain, verify the saved order and provider record before starting another sale. The existing RPC sends a combined payment amount and method. Per-tender settlement and server-side exactly-once behavior have not been verified. Prior backup and permissions checks remain open.
