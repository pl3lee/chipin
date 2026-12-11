import { normalizeServerUrl } from "./server-url"

export type BuildKind = "development" | "preview" | "production"

// A build that is not a development build ships to people (or to testers in a
// release build), so it keeps the restricted network policy and starts on the
// official server.
export const isReleaseKind = (kind: BuildKind): boolean =>
  kind !== "development"

export const parseBuildKind = (value: unknown): BuildKind => {
  if (value === "preview" || value === "production") {
    return value
  }

  return "development"
}

// EAS issues one project id per Expo project; the app needs it to ask for a
// push token, and a build made without it has none.
export const parseProjectId = (value: unknown): string | null =>
  typeof value === "string" && value.trim() !== "" ? value.trim() : null

// The default server is an origin the build ships with. An empty or malformed
// value means the build has none, and the connect screen asks for an address.
export const parseDefaultServerUrl = (value: unknown): string | null => {
  if (typeof value !== "string" || value.trim() === "") {
    return null
  }

  try {
    return normalizeServerUrl(value).origin
  } catch {
    return null
  }
}
