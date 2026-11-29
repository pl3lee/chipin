import Constants from "expo-constants"

import type { BuildKind } from "./app-config"
import {
  isReleaseKind,
  parseBuildKind,
  parseDefaultServerUrl,
} from "./app-config"

const readExtra = (key: string): unknown => {
  const extra: unknown = Constants.expoConfig?.extra
  if (typeof extra !== "object" || extra === null || !(key in extra)) {
    return undefined
  }

  return (extra as Record<string, unknown>)[key]
}

// Build-time values from app.config.ts. They are read once: neither changes
// while the app runs.
export const buildKind: BuildKind = parseBuildKind(readExtra("buildKind"))
export const isReleaseBuild: boolean = isReleaseKind(buildKind)
export const defaultServerUrl: string | null = parseDefaultServerUrl(
  readExtra("defaultServerUrl")
)
