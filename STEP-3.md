# Step 3 | NM MART account and workspace access

Apply the ZIP to a branch with Step 1 and Step 2 already applied. The ZIP contains changed files only. Review local edits first. From the project root, run npm run check. The separate cumulative patch is for a clean c4626ba checkout and includes both earlier steps and the redesign. Use only one delivery method.

## Changes

- Use the verified admin profile and session identity for protected rendering. Check active status, tenant ID and company code before mounting the dashboard. Rely on the company already verified at sign-in instead of reassigning a tenant from the URL.
- Follow USER_ROLES for menus, deep links and order notifications. Restrict platform company management and theme tools to platform super-admin routes. A cashier lands on sale-entry. An unassigned account receives a sign-out option.
- Recreate workspace data providers on store, role or account changes. Release the global refresh callback on unmount. Remove the inventory provider's default company and stored-profile fallback.
- Prevent overlapping sign-ins, reject stale sign-in completion and attempt local sign-out on post-auth verification failure.

## Evidence and remaining staging work

Automated coverage includes 8 configured roles × 49 tabs × 2 route modes, mismatched identity, inactive accounts, store mismatch, notification links and local route aliases. Chromium smoke tests used mock data and blocked external requests. The mock company uses the legacy nm-mart slug, so the verified dashboard resolves to /dashboard.

Client routing is a UI control. Database access enforcement depends on Supabase RLS and RPC permissions. No production policy, auth account or database row was changed. No live credential tests were performed.

Before deployment use isolated staging with synthetic stores A and B. Confirm the allowed and denied operations for each business role with the owner. Verify server policies with approved fixture accounts. Check login, wrong workspace, password reset, expiry, cross-tab logout, revoked membership, role change, switching A to B during in-flight sync, and handover of POS/printing sessions. Confirm that prior-store records never appear. Keep Step 2's release hold until backup and staging checks are complete.
