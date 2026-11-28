import type { ConfigContext, ExpoConfig } from "expo/config"

// Self-hosted origins are not known at build time, so both platforms must
// allow plain http. The setting applies to development and production builds;
// Expo Go brings its own manifest.
export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: "ChipIn",
  slug: "chipin",
  version: "0.1.0",
  orientation: "portrait",
  scheme: "chipin",
  userInterfaceStyle: "automatic",
  icon: "./assets/icon.png",
  ios: {
    bundleIdentifier: "app.chipin.mobile",
    infoPlist: {
      NSAppTransportSecurity: {
        NSAllowsArbitraryLoads: true,
      },
    },
    supportsTablet: true,
  },
  android: {
    adaptiveIcon: {
      backgroundColor: "#F7F2E8",
      foregroundImage: "./assets/splash-icon.png",
    },
    package: "app.chipin.mobile",
    predictiveBackGestureEnabled: false,
  },
  plugins: [
    "expo-router",
    [
      "expo-image-picker",
      {
        cameraPermission: "ChipIn uses the camera to photograph receipts.",
        photosPermission: "ChipIn attaches receipt photos to expenses.",
      },
    ],
    [
      "expo-build-properties",
      {
        android: {
          usesCleartextTraffic: true,
        },
      },
    ],
    [
      "expo-splash-screen",
      {
        backgroundColor: "#F7F2E8",
        dark: {
          backgroundColor: "#171512",
        },
        image: "./assets/splash-icon.png",
        imageWidth: 180,
        resizeMode: "contain",
      },
    ],
  ],
  experiments: {
    reactCompiler: true,
  },
})
