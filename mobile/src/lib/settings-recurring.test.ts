import { describe, expect, it } from "vitest"

import {
  formatScheduleDate,
  frequencyLabel,
  scheduleCadence,
  scheduleTitle,
  stopScheduleMessage,
} from "./settings-recurring"

describe("frequencyLabel", () => {
  it("names the known frequencies and falls back to the raw value", () => {
    expect(frequencyLabel("monthly")).toBe("monthly")
    expect(frequencyLabel("biweekly")).toBe("every two weeks")
    expect(frequencyLabel("fortnightly")).toBe("Fortnightly")
    expect(frequencyLabel("")).toBe("once")
  })
})

const thisYear = new Date().getFullYear()

describe("formatScheduleDate", () => {
  it("writes the compact shape, with the year only when it is not this one", () => {
    expect(formatScheduleDate(`${thisYear}-12-20`)).toBe("Dec 20")
    expect(formatScheduleDate(`${thisYear - 1}-12-20`)).toBe(
      `Dec 20, ${thisYear - 1}`
    )
    expect(formatScheduleDate(`${thisYear}-12-20T00:00:00Z`)).toBe("Dec 20")
    expect(formatScheduleDate("soon")).toBe("soon")
  })
})

describe("scheduleCadence", () => {
  it("says when the next expense is due", () => {
    expect(scheduleCadence("weekly", `${thisYear}-01-05`)).toBe(
      "weekly · next on Jan 5"
    )
  })
})

describe("scheduleTitle", () => {
  it("falls back for an empty description", () => {
    expect(scheduleTitle("  Rent ")).toBe("Rent")
    expect(scheduleTitle("   ")).toBe("Untitled expense")
  })
})

describe("stopScheduleMessage", () => {
  it("names the schedule, amount, next date and preserved history", () => {
    expect(
      stopScheduleMessage(" Rent ", "$2,400.00", `${thisYear}-01-05`)
    ).toBe(
      '"Rent" · $2,400.00. Next on Jan 5. Existing expenses stay in your history.'
    )
  })

  it("omits the next date when there is none", () => {
    expect(stopScheduleMessage("", "$10.00", null)).toBe(
      '"Untitled expense" · $10.00. Existing expenses stay in your history.'
    )
  })
})
