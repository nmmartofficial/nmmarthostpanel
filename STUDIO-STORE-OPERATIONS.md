# App Studio tools 28 and 29
Open **App Config → App Studio → Store operations & publishing**.

- **Store Hours & Holiday Manager** saves the weekly India-time schedule, date-based closures and a temporary delivery pause in the existing Studio draft and publish flow. It is off by default. It does not change customer displays, checkout or order acceptance until those clients and services are integrated separately.
- **Preview & Publish Check** reads the current AppHost configuration and the admin's unsaved edits. It shows a settings preview and checks the proposed configuration before the existing Publish action. It does not certify that the current customer build implements a setting or that a linked file still exists.
- **Versions** is reused. An old snapshot that predates store hours preserves the current published hours; it does not turn store hours off accidentally. Home layout and notification campaigns are still separate tools.

Apply only the scoped Store Hours migration to AppHost before releasing the admin code. Verify the new default is disabled, prior settings are unchanged, and unauthenticated callers still cannot save drafts. Never replay archived SQL. No separate job or notification configuration is needed for these two tools.

### Customer sync readiness

Preview & Publish Check includes a read-only **Check published API** button. It queries
`read_studio_config(p_tenant, p_company)` with the public key, not an admin session,
and compares the returned revision and Store Hours to the loaded published record.
Neither the local draft nor saved shared draft is submitted.

The customer website source reviewed for this change still reads legacy Store Config
keys. Checkout calls the existing secure place-order flow. This panel does not
establish that the current website or Android build consumes Studio settings, that the
server enforces availability/prices, or that a promotional notification reached a
device. Before enabling Store Hours for customer traffic, separately integrate
and verify the customer display and the authoritative checkout path (including
retries). A disabled/absent configuration must preserve existing behavior.
