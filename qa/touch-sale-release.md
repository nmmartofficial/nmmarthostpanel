# NM Mart Touch Sale release gates

## Read-only report release

- Keep current AppHost and the existing Admin/Website/Android data flows.
- Verify exact Admin review commit, build, regression suite, approved tenant and roles.
- Verify live report RPC existence and privileges. Do not treat a successful build or HTTP response as authenticated financial acceptance.
- Verify the live Admin shell and report chunks separately after publishing. The release only adds read-only report flows; existing credit and cost actions are not part of the read-only smoke test.
- Never create a production bill, wallet movement, credit adjustment, return, refund, or GST note to test. Do not touch unmatched historical receipts. Do not enable any new SQL from the review directories or replay old migrations.

## Separate backend release and rollback

- Confirm the current encrypted AppHost archive and rehearse restoring to an isolated compatible PostgreSQL instance with jobs and egress disabled. Verify Auth, roles, tenant/company boundaries, orders, receipts, tender and stock integrity. Native PostgreSQL archive metadata and synthetic restore are not proof of production recovery.
- GST portal filing, nonzero CESS and unsupported interstate tax, fiscal bill correction, digital settlement, missing historical costs, and actual printer/cutter and device acceptance remain distinct evidence gates.
- Before promoting financial changes, compare exact deployed function bodies and applied migration history; validate incremental DDL and rollback on the isolated restore. Do not modify prior offer migrations or weaken grants and RLS.
- UI rollback target is the previously verified Admin production commit. The reports release has no active SQL or data writes. A UI rollback does not undo financial transactions or SQL changes.
