# POS Master connections (isolated review only)

The SQL foundation is additive and stages named records for Size, Branch,
Counter and Customer Type. Counter printer labels are metadata, not POS print
routing. No example store records are inserted. There is no hard delete via the
application role. Version checks are required on the client update.

Do not apply this file to the live AppHost as an untracked SQL change.
The repository's migration history and staging restore release gate still apply.
The test mirrors the observed `nm_access.is_admin(bigint,text)` store and role
contract. It does not certify the production Auth/RLS session or a production
restore.

Not included in the connection:
- Associate size, branch or type with historic/new sales or change company tenancy.
- Resolve actual counter/receipt printer routing or submit jobs.
- Save or price Amount Scheme, Happy Hours or cross-item Buy X Get Y. Existing same-item BOGO is distinct. These need an explicit schema
  and checkout contract, with server pricing, stock, accounting and refund tests.
- Invent Account Group, Card No. or F Value: those fields are absent from live
  Account Master. Existing account data and CRUD are separate.

The rate-mapping candidate is independent of the named-master SQL. Test it only
in the isolated environment; it requires the existing store admin and product contracts. It stores up to five distinct quantity/rate/discount tiers
per active product; the corresponding POS screen lists only saved mappings.
This does not apply the rates to billing or change the base catalog price.
