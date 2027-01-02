# Global website Product PNG Mode

Review only. No bulk rewrite, no object-storage changes, no published flag by default. The Admin switch is in App Studio → Advanced images → Website card controls. The owner uses the existing shared draft/publish workflow. Product card rendering loads the original first and makes bounded in-browser PNG variants from the clean, border-connected nearly white sections. Product text and interior whites are preserved; ambiguous, already-transparent or inaccessible images fall back to the original. This enables the mode on all cards, not guaranteed cutouts on all images. Product details, category/brand assets, Android, and POS are unchanged.

Release order after AppHost's release hold is cleared:
1. Verify the live definition of the Studio validator and current POS/database prerequisites. Apply the guarded SQL from this review only with approved scoped migration evidence.
2. Deploy the website reader and then the admin switch. Keep it off until the owner opts in.
3. Rehearse publish and unpublish on an isolated store with real representative photo categories. Confirm iPhone and Android-browser CORS/canvas behavior, a page reload, normal art and an off/on round trip. On disabled and unconvertible assets, compare to the original.
4. Revert by publishing PNG Mode off; original photos remain untouched. Do not bulk convert or overwrite the catalog.
