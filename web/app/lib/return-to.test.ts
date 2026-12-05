import { describe, expect, it } from "vitest"

import { safeReturnToPath } from "./return-to"

describe("safeReturnToPath", () => {
  it("keeps same-origin paths, including their query string", () => {
    expect(safeReturnToPath("/device?user_code=BCDF-GHJK")).toBe(
      "/device?user_code=BCDF-GHJK"
    )
    expect(safeReturnToPath("  /app  ")).toBe("/app")
  })

  it("rejects values that would leave the site", () => {
    expect(safeReturnToPath("//evil.example.com")).toBeNull()
    expect(safeReturnToPath("https://evil.example.com")).toBeNull()
    expect(safeReturnToPath("/\\evil.example.com")).toBeNull()
    expect(safeReturnToPath("/claim\nSet-Cookie: x=1")).toBeNull()
  })

  it("rejects control characters that browsers strip", () => {
    expect(safeReturnToPath("/\t/attacker.example")).toBeNull()
    expect(safeReturnToPath("/\n/attacker.example")).toBeNull()
    expect(safeReturnToPath("/\r/attacker.example")).toBeNull()
    expect(safeReturnToPath("/app\u0000")).toBeNull()
    expect(safeReturnToPath("/app\u007f")).toBeNull()
  })

  it("rejects empty and non-string values", () => {
    expect(safeReturnToPath("")).toBeNull()
    expect(safeReturnToPath("   ")).toBeNull()
    expect(safeReturnToPath(undefined)).toBeNull()
    expect(safeReturnToPath(42)).toBeNull()
  })
})
