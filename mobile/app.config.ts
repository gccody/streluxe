import type { ExpoConfig } from "expo/config";

const config: ExpoConfig = {
  name: "Streluxe",
  slug: "streluxe",
  version: "0.1.0",
  scheme: "streluxe",
  // The app stays upright; only the player turns.
  orientation: "default",
  icon: "./assets/icon.png",
  userInterfaceStyle: "dark",
  backgroundColor: "#000000",
  ios: {
    bundleIdentifier: "com.gccody.streluxe",
    supportsTablet: true,
    config: { usesNonExemptEncryption: false },
    infoPlist: {
      // Picture in Picture needs this too, not only sound in the background.
      UIBackgroundModes: ["audio"],
      // For a server running on this network. Everything else has to use HTTPS.
      NSAppTransportSecurity: { NSAllowsLocalNetworking: true },
    },
  },
  android: {
    package: "com.gccody.streluxe",
    adaptiveIcon: { foregroundImage: "./assets/icon-foreground.png", backgroundColor: "#000000" },
    permissions: [],
    blockedPermissions: [
      "android.permission.SYSTEM_ALERT_WINDOW",
      "android.permission.READ_EXTERNAL_STORAGE",
      "android.permission.WRITE_EXTERNAL_STORAGE",
      "android.permission.VIBRATE",
    ],
  },
  plugins: [
    "expo-router",
    "expo-font",
    "expo-secure-store",
    ["expo-camera", { cameraPermission: "Scan a Streluxe sign-in code on your TV or browser.", microphonePermission: false, recordAudioAndroid: false }],
    // Its AV1 decoder clashes with the player's newer one. It would only be needed for AVIF artwork.
    ["expo-image", { disableLibdav1d: true }],
    "expo-status-bar",
    "expo-web-browser",
    ["expo-splash-screen", { backgroundColor: "#000000", image: "./assets/icon.png", imageWidth: 96 }],
    ["expo-screen-orientation", { initialOrientation: "PORTRAIT_UP" }],
    ["expo-build-properties", { android: { minSdkVersion: 26 }, ios: { deploymentTarget: "16.4" } }],
    "./plugins/withPlayer",
  ],
  experiments: { typedRoutes: false, reactCompiler: false },
  extra: {
    /** Fills in the address on the sign-in screen: EXPO_PUBLIC_STRELUXE_URL=https://your-site.example */
    server: process.env.EXPO_PUBLIC_STRELUXE_URL ?? "",
  },
};

export default config;
