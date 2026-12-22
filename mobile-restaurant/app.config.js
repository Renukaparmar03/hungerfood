const fs = require("fs");
const path = require("path");

// Push needs Firebase's google-services.json for com.hunger.restaurant. Until it is
// added (see CONVERSION_CHECKLIST.md), the app builds without FCM.
const googleServicesFile = fs.existsSync(path.join(__dirname, "google-services.json"))
  ? "./google-services.json"
  : undefined;

module.exports = {
  expo: {
    name: "Hunger Restaurant",
    slug: "hunger-restaurant",
    scheme: "hunger-restaurant",
    version: "1.0.1",
    // Phone app only: without this, `eas update` also bundles web and fails on react-native-web.
    platforms: ["android", "ios"],
    orientation: "portrait",
    icon: "./assets/icon.png",
    userInterfaceStyle: "automatic",
    android: {
      package: "com.hunger.restaurant",
      versionCode: 2,
      adaptiveIcon: {
        foregroundImage: "./assets/android-icon-foreground.png",
        backgroundImage: "./assets/android-icon-background.png",
        backgroundColor: "#120009",
      },
      googleServicesFile,
      permissions: [
        "android.permission.ACCESS_COARSE_LOCATION",
        "android.permission.ACCESS_FINE_LOCATION",
        "android.permission.CAMERA",
        "android.permission.POST_NOTIFICATIONS",
        "android.permission.VIBRATE",
        // New-order card (modules/order-alert): drawn over other apps, over the lock screen, and kept
        // alive by a short foreground service while it rings.
        "android.permission.SYSTEM_ALERT_WINDOW",
        "android.permission.USE_FULL_SCREEN_INTENT",
        "android.permission.WAKE_LOCK",
      ],
      blockedPermissions: ["android.permission.RECORD_AUDIO"],
    },
    plugins: [
      [
        "expo-build-properties",
        {
          android: {
            // The SDK 58 template turns R8 on for release builds. R8 strips Room's generated
            // WorkDatabase_Impl (WorkManager, used by Firebase/expo-notifications) and the app
            // crashes at launch; Razorpay and other reflection-based SDKs need keep rules too.
            enableMinifyInReleaseBuilds: false,
            enableShrinkResourcesInReleaseBuilds: false,
          },
        },
      ],
      "expo-router",
      "expo-status-bar",
      "expo-secure-store",
      "expo-font",
      "expo-image",
      "expo-sharing",
      [
        "expo-splash-screen",
        {
          image: "./assets/splash-native.png",
          imageWidth: 200,
          resizeMode: "contain",
          backgroundColor: "#120009",
        },
      ],
      [
        "react-native-maps",
        { androidGoogleMapsApiKey: process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY },
      ],
      [
        "expo-location",
        {
          locationWhenInUsePermission:
            "Hunger Restaurant uses your location to set your outlet on the map.",
        },
      ],
      [
        "expo-image-picker",
        { photosPermission: "Allow Hunger Restaurant to choose photos for your menu and documents.", cameraPermission: "Allow Hunger Restaurant to take photos of your menu and documents." },
      ],
      [
        "expo-notifications",
        {
          icon: "./assets/notification-icon.png",
          color: "#B80B3D",
          defaultChannel: "default",
          sounds: ["./assets/sounds/restaurant_order_ring.wav"],
        },
      ],
      "@react-native-community/datetimepicker",
      ["expo-audio", { microphonePermission: false }],
      "expo-video",
      "./plugins/withReleaseSigning",
      "./plugins/withPhoneAbis",
    ],
    experiments: {
      typedRoutes: false,
    },
    // OTA updates (EAS Update). JS/asset changes ship with `eas update`; a native change (new
    // package, plugin, permission, icon/splash) needs a new APK AND a bumped `version`, so old
    // installs never receive JS built for native code they do not have.
    runtimeVersion: { policy: "appVersion" },
    updates: {
      url: "https://u.expo.dev/414798ca-0718-4897-bf3a-e41403c46f25",
      checkAutomatically: "ON_LOAD",
      fallbackToCacheTimeout: 0,
    },
    owner: "hunger123",
    extra: {
      eas: {
        projectId: "414798ca-0718-4897-bf3a-e41403c46f25",
      },
    },
  },
};
