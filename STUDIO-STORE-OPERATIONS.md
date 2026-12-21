# App Studio tools 28 and 29
Open **App Config → App Studio → Store operations & publishing**.

- **Store Hours & Holiday Manager** saves the weekly India-time schedule, date-based closures and a temporary delivery pause in the existing Studio draft and publish flow. It is off by default. It does not change customer displays, checkout or order acceptance until those clients and services are integrated separately.
- **Preview & Publish Check** reads the current AppHost configuration and the admin's unsaved edits. It shows a settings preview and checks the proposed configuration before the existing Publish action. It does not certify that the current customer build implements a setting or that a linked file still exists.
- **Versions** is reused. An old snapshot that predates store hours preserves the current published hours; it does not turn store hours off accidentally. Home layout and notification campaigns are still separate tools.

Apply only the scoped Store Hours migration to AppHost before releasing the admin code. Verify the new default is disabled, prior settings are unchanged, and unauthenticated callers still cannot save drafts. Never replay archived SQL. No separate job or notification configuration is needed for these two tools.
