import Constants from "expo-constants"

import type { BuildKind } from "./app-config"
import {
  isReleaseKind,
  parseBuildKind,
  parseDefaultServerUrl,
  parseProjectId,
} from "./app-config"

const readExtra = (path: readonly string[]): unknown => {
  let value: unknown = Constants.expoConfig?.extra
  for (const key of path) {
    if (typeof value !== "object" || value === null || !(key in value)) {
      return undefined
    }
    value = (value as Record<string, unknown>)[key]
  }

  return value
}

// Build-time values from app.config.ts. They are read once: none of them
// changes while the app runs.
export const buildKind: BuildKind = parseBuildKind(readExtra(["buildKind"]))
export const isReleaseBuild: boolean = isReleaseKind(buildKind)
export const defaultServerUrl: string | null = parseDefaultServerUrl(
  readExtra(["defaultServerUrl"])
)
export const easProjectId: string | null = parseProjectId(
  readExtra(["eas", "projectId"])
)
