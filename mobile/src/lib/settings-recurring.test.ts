import { describe, expect, it } from "vitest"

import {
  formatScheduleDate,
  frequencyLabel,
  scheduleCadence,
  scheduleTitle,
} from "./settings-recurring"

describe("frequencyLabel", () => {
  it("names the known frequencies and falls back to the raw value", () => {
    expect(frequencyLabel("monthly")).toBe("monthly")
    expect(frequencyLabel("biweekly")).toBe("every two weeks")
    expect(frequencyLabel("fortnightly")).toBe("Fortnightly")
    expect(frequencyLabel("")).toBe("once")
  })
})

describe("formatScheduleDate", () => {
  it("formats a plain date and keeps anything else as it is", () => {
    expect(formatScheduleDate("2026-12-20")).toBe("Dec 20, 2026")
    expect(formatScheduleDate("2026-12-20T00:00:00Z")).toBe("Dec 20, 2026")
    expect(formatScheduleDate("soon")).toBe("soon")
  })
})

describe("scheduleCadence", () => {
  it("says when the next expense is due", () => {
    expect(scheduleCadence("weekly", "2026-01-05")).toBe(
      "weekly · next on Jan 5, 2026"
    )
  })
})

describe("scheduleTitle", () => {
  it("falls back for an empty description", () => {
    expect(scheduleTitle("  Rent ")).toBe("Rent")
    expect(scheduleTitle("   ")).toBe("Untitled expense")
  })
})
