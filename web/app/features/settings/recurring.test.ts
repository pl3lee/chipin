import { describe, expect, it } from "vitest"

import {
  formatScheduleDate,
  frequencyLabel,
  scheduleCadence,
} from "./recurring"

describe("frequencyLabel", () => {
  it("names the supported frequencies", () => {
    expect(frequencyLabel("weekly")).toBe("Weekly")
    expect(frequencyLabel("biweekly")).toBe("Every two weeks")
    expect(frequencyLabel("monthly")).toBe("Monthly")
    expect(frequencyLabel("yearly")).toBe("Yearly")
  })

  it("capitalises unknown values and falls back for empty ones", () => {
    expect(frequencyLabel("quarterly")).toBe("Quarterly")
    expect(frequencyLabel("")).toBe("Once")
  })
})

describe("formatScheduleDate", () => {
  it("formats a plain date without shifting the day", () => {
    expect(formatScheduleDate("2026-12-20")).toBe("Dec 20, 2026")
    expect(formatScheduleDate("2026-01-01")).toBe("Jan 1, 2026")
  })

  it("passes through malformed values", () => {
    expect(formatScheduleDate("soon")).toBe("soon")
  })
})

describe("scheduleCadence", () => {
  it("joins the frequency and the next date", () => {
    expect(scheduleCadence("monthly", "2026-12-20")).toBe(
      "Monthly · next on Dec 20, 2026"
    )
  })
})
