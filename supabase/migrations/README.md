# Release hold

The AppHost project already has 35 recorded migrations absent from this checkout.
Do not use db push, reset, migration repair or automatic deployment from this
directory until migration history and a staging restore have been verified.
Versions 20261230140247 and 20261230150139 are recorded in the live history.
Their local files are pinned by the layout test. No new migrations are permitted
by that test until the broader history reconciliation is complete.
See ../../STEP-2.md for the reconciliation process. Legacy SQL is reference only.
