import type { ExpoConfig } from "expo/config";

const config: ExpoConfig = {
  name: "SURAKSHA",
  slug: "omen-secure",
  version: "1.0.0",
  scheme: "omensecure",
  icon: "./assets/icon.png",
  orientation: "default",
  userInterfaceStyle: "light",
  ios: {
    bundleIdentifier:
      process.env.IOS_BUNDLE_IDENTIFIER || "org.omensecure.mobile",
    supportsTablet: true,
    config: { googleMapsApiKey: process.env.GOOGLE_MAPS_IOS_API_KEY },
    infoPlist: {
      UIBackgroundModes: ["location", "remote-notification"],
      NSLocationWhenInUseUsageDescription:
        "Use your actual location to plan walking routes and report hazards.",
      NSLocationAlwaysAndWhenInUseUsageDescription:
        "During a journey you explicitly start, share GPS updates with SURAKSHA when the screen is locked or you use another app. Stop the journey to stop monitoring.",
    },
  },
  android: {
    package: process.env.ANDROID_APPLICATION_ID || "org.omensecure.mobile",
    googleServicesFile: process.env.GOOGLE_SERVICES_JSON,
    config: { googleMaps: { apiKey: process.env.GOOGLE_MAPS_ANDROID_API_KEY } },
    permissions: [
      "ACCESS_COARSE_LOCATION",
      "ACCESS_FINE_LOCATION",
      "ACCESS_BACKGROUND_LOCATION",
      "FOREGROUND_SERVICE",
      "FOREGROUND_SERVICE_LOCATION",
      "POST_NOTIFICATIONS",
    ],
    blockedPermissions: [
      "android.permission.RECORD_AUDIO",
      "android.permission.READ_EXTERNAL_STORAGE",
      "android.permission.WRITE_EXTERNAL_STORAGE",
    ],
  },
  plugins: [
    "expo-dev-client",
    "expo-secure-store",
    "expo-font",
    [
      "expo-location",
      {
        locationAlwaysAndWhenInUsePermission:
          "Allow journey GPS while your screen is locked or another app is open. Monitoring starts only when you start a journey.",
        isIosBackgroundLocationEnabled: true,
        isAndroidBackgroundLocationEnabled: true,
        isAndroidForegroundServiceEnabled: true,
      },
    ],
    ["expo-notifications", { defaultChannel: "journey-safety" }],
    "./plugins/withWorkManagerProguard",
    "./plugins/withCleartextTraffic",
  ],
  extra: { eas: { projectId: process.env.EXPO_PUBLIC_EAS_PROJECT_ID } },
};
export default config;
