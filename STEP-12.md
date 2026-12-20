# Step 12 — Release checks

## Web and Android entry

Run npm run check, then the synthetic suite documented in STEP-10.md. The additional mobile case starts at /orders?mode=app, signs in and verifies that the Orders screen retains app mode. It does not require a real account.

The web release tests compare the Android application ID, namespace, launcher and URL with the web manifest. The synced Android assets must contain the HTTPS Orders entry. The device test resolves the launcher activity for in.nmmart.orders without starting a live order.

## Native build and device checks

Use JDK 21, Node 24, Android SDK platform 37 and compatible build tools. The manual Android debug checks workflow runs the web checks and compiles the debug app and device tests. It does not publish an APK or deploy the web app.

```sh
npm ci
npm run android:sync
cd android
sh gradlew testDebugUnitTest assembleDebug assembleDebugAndroidTest
sh gradlew connectedDebugAndroidTest
```

The last command requires an attached test device or emulator. Check foreground and background notifications, resume, logout, offline recovery, scanner and receipt printer with authorized test data. Capacitor loads the remote admin site. The Android build alone does not change its content. The repo does not contain a Google services configuration for native notifications.

Keep the Android build, real device smoke test and staging transaction checks separate from a successful web build. Do not use a web rollback to reverse financial transactions.

## Local result

Lint, all 50 test files, the production web build, synthetic browser flows and Capacitor sync passed. The OrdersRouteTest JUnit test passed against the synced assets under JDK 21. The Android Gradle build requires an SDK. The SDK manager offered platforms;android-37.0 and build-tools;37.0.0 but skipped installation because the Android SDK license was not accepted. The APK, device test and manual GitHub workflow have not been verified.
