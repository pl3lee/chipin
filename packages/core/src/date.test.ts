import { describe, expect, it } from "vitest"

import {
  localDateISO,
  longDateLabel,
  ratesDateLabel,
  shortDateLabel,
  todayISO,
} from "./date"

describe("todayISO", () => {
  it("formats today as a date input value", () => {
    expect(todayISO(new Date(2026, 10, 20, 9, 5))).toBe("2026-11-20")
  })
})

describe("shortDateLabel", () => {
  it("omits the year in the current year and keeps it outside", () => {
    const now = new Date(2026, 5, 1)
    expect(shortDateLabel("2026-01-15", now)).toBe("Jan 15")
    expect(shortDateLabel("2025-01-15", now)).toBe("Jan 15, 2025")
    expect(shortDateLabel("not a date", now)).toBe("not a date")
  })
})

describe("longDateLabel", () => {
  it("writes the long date with the year", () => {
    expect(longDateLabel("2026-01-15")).toBe("January 15, 2026")
    expect(longDateLabel("2026-12-03")).toBe("December 3, 2026")
    expect(longDateLabel("today")).toBe("today")
  })
})

describe("ratesDateLabel", () => {
  it("always writes the full date with the year", () => {
    expect(ratesDateLabel("2026-01-15")).toBe("January 15, 2026")
    expect(ratesDateLabel("today")).toBe("today")
  })
})

describe("localDateISO", () => {
  it("gives the previous local day in a negative-offset zone", () => {
    const previousTZ = process.env.TZ
    process.env.TZ = "America/New_York"
    try {
      expect(localDateISO("2026-12-14T02:30:00Z")).toBe("2026-12-13")
      expect(localDateISO("2026-12-14")).toBe("2026-12-14")
    } finally {
      if (previousTZ === undefined) {
        delete process.env.TZ
      } else {
        process.env.TZ = previousTZ
      }
    }
  })

  it("returns null for an unparseable value", () => {
    expect(localDateISO("not a timestamp")).toBeNull()
  })
})
