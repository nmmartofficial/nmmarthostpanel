# Installed Android icon

App Studio stores the uploaded image as the source for the next Android release. Publishing Studio settings does not replace the native icon. Select **Default** for the launcher preset to use the generated icon.

Copy the HTTPS image URL from the Studio field after saving and publishing. With JDK 17 or newer, generate an empty resource directory outside the Android source tree:

    java GenerateLauncherIcons.java "<Studio image URL or local PNG/JPEG>" "<absolute path to new res directory>"

From the app's `android` directory, build the signed release using the existing signing configuration:

    .\gradlew.bat --init-script "<absolute path to launcher-overlay.gradle>" "-PnmLauncherRes=<absolute path to generated res directory>" bundleRelease

Use `assembleRelease` for an APK. Test the icon on a device and increase the app version before distributing an update. The generated adaptive icon keeps artwork inside the safe area. PNG and JPEG inputs up to 5 MB are supported. Existing users receive the new icon with the app update.
