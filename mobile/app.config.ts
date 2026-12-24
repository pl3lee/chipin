import type { ConfigContext, ExpoConfig } from "expo/config"

import packageJson from "./package.json"

// The one input that decides what a build may do over the network and which
// server it starts on. EAS sets it per profile in eas.json; a local run stays a
// development build.
type BuildKind = "development" | "preview" | "production"

const OFFICIAL_SERVER_URL = "https://getchipin.app"

// EAS resolves this file again on its builder, without the runner's
// environment, so the build profile carries these as EAS environment variables.
const readOptionalEnv = (value: string | undefined): string | null => {
  const trimmed = value?.trim() ?? ""

  return trimmed === "" ? null : trimmed
}

// Source map upload is opt-in per build: only an EAS environment that sets
// CHIPIN_UPLOAD_SOURCEMAPS=true adds the PostHog Expo plugin, and the plugin
// carries no host, project or credential values. The operator supplies those
// to the CLI on the builder (see mobile/README.md); nothing is embedded here.
const readSourceMapUpload = (): { dotenvFile?: string } | null => {
  if (process.env.CHIPIN_UPLOAD_SOURCEMAPS !== "true") {
    return null
  }
  const dotenvFile = readOptionalEnv(process.env.CHIPIN_POSTHOG_DOTENV_FILE)
  return dotenvFile === null ? {} : { dotenvFile }
}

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
  const owner = readOptionalEnv(process.env.EXPO_OWNER)
  const projectId = readOptionalEnv(process.env.EAS_PROJECT_ID)
  const sourceMapUpload = readSourceMapUpload()

  return {
    ...config,
    name: "ChipIn",
    slug: "chipin",
    version: packageJson.version,
    ...(owner === null ? {} : { owner }),
    orientation: "portrait",
    scheme: "chipin",
    userInterfaceStyle: "automatic",
    icon: "./assets/icon.png",
    ios: {
      bundleIdentifier: "app.chipin.mobile",
      icon: {
        light: "./assets/icon.png",
        dark: "./assets/icon-dark.png",
        tinted: "./assets/icon-tinted.png",
      },
      infoPlist: {
        CADisableMinimumFrameDurationOnPhone: true,
        // App Store Connect asks every TestFlight build the export compliance
        // question; the app only makes standard TLS connections through the OS,
        // so this answers it once.
        ITSAppUsesNonExemptEncryption: false,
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
      supportsTablet: false,
      // Sign in with Apple needs the entitlement the plugin adds, and the flag
      // that tells iOS the app offers it.
      usesAppleSignIn: true,
    },
    android: {
      adaptiveIcon: {
        backgroundColor: "#2F5D4B",
        foregroundImage: "./assets/android-foreground.png",
        monochromeImage: "./assets/android-monochrome.png",
      },
      package: "app.chipin.mobile",
      predictiveBackGestureEnabled: false,
    },
    plugins: [
      "expo-router",
      "expo-apple-authentication",
      "expo-notifications",
      [
        "expo-image-picker",
        {
          cameraPermission:
            "ChipIn uses the camera to scan receipts and agent sign-in codes.",
          photosPermission:
            "ChipIn uses your photos to choose a profile photo and attach receipt photos to expenses.",
          // The plugin adds RECORD_AUDIO and NSMicrophoneUsageDescription without
          // this, and a receipt is a photo, never a recording.
          microphonePermission: false,
        },
      ],
      [
        "expo-camera",
        {
          cameraPermission:
            "ChipIn uses the camera to scan receipts and agent sign-in codes.",
          // The scanner reads a QR code; it never records sound.
          microphonePermission: false,
          recordAudioAndroid: false,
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
      ...(sourceMapUpload !== null
        ? [
            [
              "posthog-react-native/expo",
              {
                ...sourceMapUpload,
                // Native crash symbols stay off: native queues cannot be
                // discarded synchronously on a server switch from JS, so
                // native crash collection is disabled at runtime as well.
                uploadNativeSymbols: false,
              },
            ] as [
              string,
              { dotenvFile?: string; uploadNativeSymbols: boolean },
            ],
          ]
        : []),
      [
        "expo-splash-screen",
        {
          backgroundColor: "#F7F2E8",
          dark: {
            backgroundColor: "#171512",
            image: "./assets/splash-icon-dark.png",
          },
          image: "./assets/splash-icon.png",
          imageWidth: 180,
          resizeMode: "contain",
        },
      ],
    ],
    extra: {
      ...config.extra,
      ...(projectId === null ? {} : { eas: { projectId } }),
      buildKind,
      defaultServerUrl: readDefaultServerUrl(buildKind),
    },
    experiments: {
      reactCompiler: true,
    },
  }
}
