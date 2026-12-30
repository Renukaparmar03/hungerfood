const fs = require("fs");
const path = require("path");

// Push needs Firebase's google-services.json (project hunger-69bba, the one the backend sends
// from) with a client for com.hunger.delivery. Without it the app builds without FCM.
const googleServicesFile = fs.existsSync(path.join(__dirname, "google-services.json"))
  ? "./google-services.json"
  : undefined;

// EAS project @hunger123/hunger-delivery (created with `eas init`); OTA updates need it.
const EAS_PROJECT_ID = "6533ceae-4bce-422d-9e68-9d264782d2e2";

module.exports = {
  expo: {
    name: "Hunger Delivery",
    slug: "hunger-delivery",
    scheme: "hunger-delivery",
    version: "1.0.3",
    // Phone app only: without this, `eas update` also bundles web and fails on react-native-web.
    platforms: ["android", "ios"],
    orientation: "portrait",
    icon: "./assets/icon.png",
    userInterfaceStyle: "automatic",
    android: {
      package: "com.hunger.delivery",
      versionCode: 4,
      adaptiveIcon: {
        foregroundImage: "./assets/android-icon-foreground.png",
        backgroundImage: "./assets/android-icon-background.png",
        backgroundColor: "#120009",
      },
      googleServicesFile,
      permissions: [
        "android.permission.ACCESS_COARSE_LOCATION",
        "android.permission.ACCESS_FINE_LOCATION",
        "android.permission.ACCESS_BACKGROUND_LOCATION",
        "android.permission.FOREGROUND_SERVICE",
        "android.permission.FOREGROUND_SERVICE_LOCATION",
        "android.permission.CAMERA",
        "android.permission.POST_NOTIFICATIONS",
        "android.permission.VIBRATE",
        // New-order card (modules/offer-alert): drawn over other apps, over the lock screen, and kept
        // alive by a short foreground service while it rings.
        "android.permission.SYSTEM_ALERT_WINDOW",
        "android.permission.USE_FULL_SCREEN_INTENT",
        "android.permission.WAKE_LOCK",
      ],
      blockedPermissions: [
        "android.permission.RECORD_AUDIO",
        "android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK",
      ],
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
          isAndroidBackgroundLocationEnabled: true,
          isAndroidForegroundServiceEnabled: true,
          androidForegroundServiceIcon: "./assets/notification-icon.png",
          locationWhenInUsePermission:
            "Hunger Delivery uses your location to send you nearby orders, show your live position to the customer and restaurant during deliveries, and calculate trip distances.",
          locationAlwaysAndWhenInUsePermission:
            "Hunger Delivery collects your location while you are online, even when the app is closed or not in use, to send nearby orders and share live delivery tracking.",
        },
      ],
      [
        "expo-image-picker",
        { photosPermission: "Allow Hunger Delivery to choose photos for your documents.", cameraPermission: "Allow Hunger Delivery to take your selfie and document photos." },
      ],
      // In-app front camera inside the "Verify Identity" circle (shift-start selfie).
      [
        "expo-camera",
        { cameraPermission: "Allow Hunger Delivery to take your shift-start selfie.", recordAudioAndroid: false },
      ],
      [
        "expo-notifications",
        {
          icon: "./assets/notification-icon.png",
          color: "#C2185B",
          defaultChannel: "default",
          sounds: ["./assets/sounds/delivery_alert.mp3"],
        },
      ],
      "@react-native-community/datetimepicker",
      // enableBackgroundPlayback defaults to true and adds FOREGROUND_SERVICE_MEDIA_PLAYBACK + a
      // mediaPlayback service; the ring only plays in the foreground (src/lib/ring.js), so keep it off.
      ["expo-audio", { microphonePermission: false, enableBackgroundPlayback: false }],
      "expo-video",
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
      url: `https://u.expo.dev/${EAS_PROJECT_ID}`,
      checkAutomatically: "ON_LOAD",
      fallbackToCacheTimeout: 0,
    },
    owner: "hunger123",
    extra: {
      eas: {
        projectId: EAS_PROJECT_ID,
      },
    },
  },
};
