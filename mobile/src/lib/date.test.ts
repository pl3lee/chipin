import { afterEach, describe, expect, it } from "vitest"

import {
  dayKey,
  formatDayLabel,
  formatLongDate,
  formatLongISODate,
  formatShortDate,
  formatTime,
} from "./date"

const originalZone = process.env.TZ

const restoreZone = (): void => {
  if (originalZone === undefined) {
    delete process.env.TZ
    return
  }
  process.env.TZ = originalZone
}

const inZone = (zone: string, assertions: () => void): void => {
  process.env.TZ = zone
  try {
    assertions()
  } finally {
    restoreZone()
  }
}

const instant = new Date("2026-03-16T04:30:00Z")
const sameMonth = new Date(2026, 2, 20)

afterEach(restoreZone)

describe("formatTime", () => {
  it("follows a zone change while the app runs", () => {
    inZone("UTC", () => {
      expect(formatTime(instant.toISOString())).toBe("4:30 AM")
      expect(formatShortDate(instant.toISOString(), sameMonth)).toBe("Mar 16")
      expect(formatLongDate(instant)).toBe("March 16, 2026")
    })

    inZone("America/Los_Angeles", () => {
      expect(dayKey(instant.toISOString())).toBe("2026-03-15")
      expect(formatTime(instant.toISOString())).toBe("9:30 PM")
      expect(formatShortDate(instant.toISOString(), sameMonth)).toBe("Mar 15")
      expect(formatLongDate(instant)).toBe("March 15, 2026")
    })

    inZone("UTC", () => {
      expect(formatTime(instant.toISOString())).toBe("4:30 AM")
      expect(formatShortDate(instant.toISOString(), sameMonth)).toBe("Mar 16")
    })
  })
})

describe("calendar values", () => {
  it("keeps an ISO date and a month on their own day in any zone", () => {
    for (const zone of ["UTC", "America/Los_Angeles", "Pacific/Auckland"]) {
      inZone(zone, () => {
        expect(formatShortDate("2026-03-15", sameMonth)).toBe("Mar 15")
        expect(formatDayLabel("2026-03-15", new Date(2026, 2, 20))).toBe(
          "Mar 15"
        )
        expect(formatDayLabel("2026-03-15", new Date(2027, 2, 20))).toBe(
          "Mar 15, 2026"
        )
      })
    }
  })

  it("writes the year only when the date is not this year", () => {
    expect(formatShortDate("2026-03-15", sameMonth)).toBe("Mar 15")
    expect(formatShortDate("2025-03-15", sameMonth)).toBe("Mar 15, 2025")
    expect(formatShortDate("2027-01-02", sameMonth)).toBe("Jan 2, 2027")

    inZone("UTC", () => {
      expect(formatShortDate("2026-03-15T04:30:00Z", sameMonth)).toBe("Mar 15")
      expect(formatShortDate("2025-03-15T04:30:00Z", sameMonth)).toBe(
        "Mar 15, 2025"
      )
    })
  })

  it("writes the long shape for a summary line", () => {
    expect(formatLongISODate("2026-12-03")).toBe("December 3, 2026")
    expect(formatLongISODate("2026-12-03T18:30:00Z")).toBeNull()
    expect(formatLongISODate("nope")).toBeNull()
  })

  it("moves only the day a timestamp falls on", () => {
    inZone("America/Los_Angeles", () => {
      expect(formatDayLabel(instant.toISOString(), new Date(2026, 2, 20))).toBe(
        "Mar 15"
      )
    })

    inZone("Pacific/Auckland", () => {
      expect(formatDayLabel(instant.toISOString(), new Date(2026, 2, 20))).toBe(
        "Mar 16"
      )
    })
  })
})
