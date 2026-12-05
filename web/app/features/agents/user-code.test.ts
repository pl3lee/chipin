import { describe, expect, it } from "vitest"

import { formatUserCode, isCompleteUserCode } from "./user-code"

describe("formatUserCode", () => {
  it("puts a dash after the fourth character of what is typed", () => {
    expect(formatUserCode("bcdf")).toBe("BCDF")
    expect(formatUserCode("bcdfg")).toBe("BCDF-G")
    expect(formatUserCode("bcdfghjk")).toBe("BCDF-GHJK")
  })

  it("keeps a pasted code that already carries its dash", () => {
    expect(formatUserCode("bcdf-ghjk")).toBe("BCDF-GHJK")
    expect(formatUserCode(" bcdf ghjk ")).toBe("BCDF-GHJK")
  })

  it("drops characters a user code never holds", () => {
    expect(formatUserCode("b1c!d?")).toBe("B1CD")
  })

  it("stops at the last character of a code", () => {
    expect(formatUserCode("bcdfghjklmnp")).toBe("BCDF-GHJK")
  })

  it("knows when every character is in", () => {
    expect(isCompleteUserCode("BCDF-GHJK")).toBe(true)
    expect(isCompleteUserCode("BCDF-GHJ")).toBe(false)
    expect(isCompleteUserCode("BCDFGHJK")).toBe(false)
  })
})
