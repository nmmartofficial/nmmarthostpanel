# Admin notification center

Dashboard bell → Enable browser alerts once on each HTTPS browser. Preferences follow the linked admin within the store. Disabling notifications mutes pushes across those devices. OS permission and sound policies still apply. The existing Push Notifications screen remains linked from the dialog.

The history lists up to 50 recent store events from installation, including muted events. New orders use the existing sender. Cancellations fire on entry into cancelled/canceled. Active products trigger on crossing to or below low_stock_threshold (fallback 5). Tests target the current registered browser only, at most once per 30 seconds per admin. The dialog refreshes every 10 seconds. Acceptance by Firebase is not a device receipt.

AppHost migration admin_bell_preferences_and_events and new-order-notification v45 are deployed. Both event paths require one-use server claims. Never put device tokens in history. History display is limited to 50, storage has no automatic pruning.
