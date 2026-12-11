import { describe, expect, it } from "vitest"

import {
  isReleaseKind,
  parseBuildKind,
  parseDefaultServerUrl,
  parseProjectId,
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

describe("parseProjectId", () => {
  it("reads the project id the build carries", () => {
    expect(parseProjectId(" 5d3a1f2c-8f5b-4a1e-9c6d-2b7e4a8f0c11 ")).toBe(
      "5d3a1f2c-8f5b-4a1e-9c6d-2b7e4a8f0c11"
    )
  })

  it("has none when the build sets none", () => {
    expect(parseProjectId(undefined)).toBeNull()
    expect(parseProjectId("")).toBeNull()
    expect(parseProjectId("   ")).toBeNull()
    expect(parseProjectId(42)).toBeNull()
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
