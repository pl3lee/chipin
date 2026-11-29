import { describe, expect, it } from "vitest"

import {
  isReleaseKind,
  parseBuildKind,
  parseDefaultServerUrl,
} from "./app-config"

describe("parseBuildKind", () => {
  it("reads the EAS profile", () => {
    expect(parseBuildKind("production")).toBe("production")
    expect(parseBuildKind("preview")).toBe("preview")
    expect(parseBuildKind("development")).toBe("development")
  })

  it("treats an unset build kind as a development build", () => {
    expect(parseBuildKind(undefined)).toBe("development")
    expect(parseBuildKind("staging")).toBe("development")
  })
})

describe("isReleaseKind", () => {
  it("keeps every kind but development under the release network policy", () => {
    expect(isReleaseKind("development")).toBe(false)
    expect(isReleaseKind("preview")).toBe(true)
    expect(isReleaseKind("production")).toBe(true)
  })
})

describe("parseDefaultServerUrl", () => {
  it("normalizes the configured origin", () => {
    expect(parseDefaultServerUrl("https://getchipin.app/")).toBe(
      "https://getchipin.app"
    )
  })

  it("has no default when the build sets none", () => {
    expect(parseDefaultServerUrl("")).toBeNull()
    expect(parseDefaultServerUrl(undefined)).toBeNull()
  })

  it("has no default when the value is not an address", () => {
    expect(parseDefaultServerUrl("not a url")).toBeNull()
  })
})
