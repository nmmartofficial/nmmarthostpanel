# App Studio · admin and Supabase

Open AppConfig → App Studio with an active linked admin account. Choose a preset or edit colors, mode, font and size. The sample store preview updates locally. Reset theme preserves the notice. Save Studio writes all display fields together. Reload fetches the latest version. Reload after conflicting changes.

AppHost migration studio_display_settings installs qa/studio-config.sql once. The read RPC returns v1 notice fields plus brand and accent (#RRGGBB), mode (Light/Dark), font (System/Serif/Rounded) and scale (95/100/110 percent). Save passes all fields with p_ prefixes plus p_tenant, p_company and p_revision. Never store confidential text, even in disabled notices. No Android build is part of this release.
