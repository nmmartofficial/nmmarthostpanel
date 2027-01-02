# Home appearance settings

App Studio → Home appearance stores `design.homeAppearance` in the existing
tenant-scoped Studio draft/publish workflow. No settings are published by the
schema migration itself.

The contract is version 1 with optional `base`, `sections` and `items`.
Resolve styles in order from base, to section, to the selected catalog item.
Items are keyed by section (categories, brands, subcategories) and catalog ID.
Supported fields are color, text, image, fit, position, shade, buttonColor,
buttonText, buttonShape and showLabel. Shade is a black overlay percentage
from 0 to 80. Image fit is cover or contain. Position is center, top, bottom,
left or right. Button shape is pill, rounded or square.

The Android client must implement this contract to render new settings.
Existing clients continue using their existing Android Display settings.
Section images are decorative backgrounds. Hero and offer content and links
must still come from published banner data; hide empty banner areas.

The incremental SQL extends the existing design validator with a baseline
guard. It does not publish a theme or alter catalog records. Test with
`node qa/studio-home-appearance.test.mjs` before deploying the admin UI.
