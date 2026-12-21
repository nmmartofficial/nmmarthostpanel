# Design management · admin release

AppHost already includes qa/studio-design.sql and qa/studio-shopping.sql through studio_design_and_shopping. On a fresh database apply both in that order after studio_releases_and_store_controls. It extends studio_workspace and read_studio_config with a design object. Drafts, publication and version restoration use the existing transaction. Historical configurations without design use the bundled defaults when opened. Existing Banner Master and festival records stay independent.

Choose App Config → App Studio → Design management. Festival theme and Banner manager each have one optional India-time window. Start is inclusive and end exclusive. Clearing both dates leaves enabled content active continuously. The backend derives festival_active and banner_active on every read. Clients need to refetch at the boundaries. The editor previews each design outside its window, with a status label. Store brand and accent remain available when the festival ends.

Bottom navigation stores four fixed destinations with editable labels, order, icons and visibility. Home stays visible. Splash uses a logo or the fallback bag and a timed animation. Banner supports up to five slides with a common ratio, interval and schedule. Advanced images sets the maximum tile width, spacing, border, shadow and columns for the existing shapes. Images use public HTTPS URLs or the existing images bucket. A file upload writes to storage before the Studio draft is published.

This release does not change customer builds. Android must consume the design contract later. Test real uploads, role-scoped writes and scheduled content on a staging store before rollout.
