# Studio 6–8 · Store home

Open App Config → App Studio. Save Studio commits the header, product cards, announcement and popup with theme and shapes. The existing layout editor below saves section order and visibility separately in home_config.mobile_home_v1. The sample phone illustrates appearance only.

AppHost migration studio_home_controls follows studio_image_shapes. It is already installed. read_studio_config returns a home object. Pass that complete object as p_home to save_studio_home along with all save_studio_appearance arguments. On a revision conflict, reload and reapply changes. The original save functions preserve home.

- Header uses title, location, cart, search and placeholder. Location previews sample text.
- Products use columns (1–3), spacing, card, price and button. These are presentation settings only.
- The top-level enabled and notice fields drive the announcement bar. home.position is relative to the header. Emergency selects red styling. Scroll speed is seconds per loop. Support pause and reduced motion.
- Popup uses popup, headline and message. Dismiss and Replay affect only the local preview. All saved content is public even when disabled. Render as plain text.
- The laptop app integration is deferred. These settings do not deliver notifications to existing installs.
