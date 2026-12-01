import type { ConfigContext, ExpoConfig } from "expo/config"

// The one input that decides what a build may do over the network and which
// server it starts on. EAS sets it per profile in eas.json; a local run stays a
// development build.
type BuildKind = "development" | "preview" | "production"

const OFFICIAL_SERVER_URL = "https://getchipin.app"

const readBuildKind = (value: string | undefined): BuildKind => {
  if (value === "preview" || value === "production") {
    return value
  }

  return "development"
}

// Store and preview builds start on the official server, so nobody has to type
// an address to get in. A development build starts with an empty field. Both
// kinds keep working when the official server is down: the connect screen
// offers "Use my own server" whatever the official one answers.
const readDefaultServerUrl = (buildKind: BuildKind): string => {
  const configured = process.env.EXPO_PUBLIC_DEFAULT_SERVER_URL?.trim() ?? ""
  if (configured !== "") {
    return configured
  }
  if (buildKind === "development") {
    return ""
  }

  return OFFICIAL_SERVER_URL
}

export default ({ config }: ConfigContext): ExpoConfig => {
  const buildKind = readBuildKind(process.env.APP_VARIANT)
  const release = buildKind !== "development"

  return {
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
        // A release build only opens TLS connections, plus plain http to the
        // local network for a server on this device. Expo Go brings its own
        // manifest and stays permissive.
        NSAppTransportSecurity: release
          ? {
              NSAllowsArbitraryLoads: false,
              NSAllowsLocalNetworking: true,
            }
          : {
              NSAllowsArbitraryLoads: true,
            },
      },
      // Sign in with Apple needs the entitlement the plugin adds, and the flag
      // that tells iOS the app offers it.
      supportsTablet: true,
      usesAppleSignIn: true,
    },
    android: {
      adaptiveIcon: {
        backgroundColor: "#F7F2E8",
        foregroundImage: "./assets/splash-icon.png",
      },
      package: "app.chipin.mobile",
      predictiveBackGestureEnabled: false,
      // The window shrinks above the keyboard; forms scroll to their buttons.
      softwareKeyboardLayoutMode: "resize",
    },
    plugins: [
      "expo-router",
      "expo-apple-authentication",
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
            usesCleartextTraffic: !release,
          },
        },
      ],
      ...(release ? ["./plugins/with-network-security-config"] : []),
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
    extra: {
      ...config.extra,
      buildKind,
      defaultServerUrl: readDefaultServerUrl(buildKind),
    },
    experiments: {
      reactCompiler: true,
    },
  }
}
