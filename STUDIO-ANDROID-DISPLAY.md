# Android display
App Config → App Studio → Design management → Android display.

- Sections: choose the full-section background image/color and separately set total tiles (1–50) and columns (1–5). The budget band's existing price tiers are not changed. The subcategory sidebar keeps its full navigation list.
- Cards: product, brand, category and subcategory style controls are separate. Individual images still come from the existing catalog photo tools. Hidden labels remain available to accessibility tools.
- Header and bottom navigation: edit appearance without changing navigation destinations. Use the existing Bottom navigation tool for individual icons, label text, order and visible destinations.
- The local sample preview is not the live app. Save Draft → Publish uses the existing role-scoped Studio workflow. Existing settings, themes and the customer website are not changed by this addition. The app needs an initial update that consumes `design.androidDisplay` via `read_studio_config`; later published design changes need no rebuild.

`qa/studio-android-display.sql` extends the existing design validator without changing read or write permissions. Apply it after the Brands Page validator; do not publish a display configuration as part of deployment.
