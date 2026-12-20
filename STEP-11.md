# Step 11 — Store and transaction checks

Run the offline browser suite as described in STEP-10.md. It now simulates an open cashier shift. A ₹149 tender cannot settle ₹150. The first ₹150 checkout receives an error, the retry must reuse its transaction ID and match company TEST. The purchase fixture rejects the first valid submission. Invoice and payment must survive the rejection and the retry must carry the correct balance. No real money, ledger or stock is involved.

Run supabase/verify-apphost.sql and supabase/verify-store-coverage.sql as read-only checks. Both returned no discrepancies for AppHost. The eight required tables had RLS enabled and policies present. Neither result establishes policy behavior. No separate Supabase branch was available.

Before relying on financial settlement, use a staging copy with synthetic stores A and B. Verify that each account sees only its store. For a payment retry verify one persisted order, one debit and one inventory movement. Reconcile tax and totals, then verify a partial return and shift close. For a rejected purchase verify zero changes to header, lines, stock and ledger. Verify restore on an isolated backup. Keep the migration hold in STEP-2.md.
