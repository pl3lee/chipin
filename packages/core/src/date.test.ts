import { describe, expect, it } from "vitest"

import { todayISO } from "./date"

describe("todayISO", () => {
  it("formats today as a date input value", () => {
    expect(todayISO(new Date(2026, 10, 20, 9, 5))).toBe("2026-11-20")
  })
})
