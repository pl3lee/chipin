import { describe, expect, it } from "vitest"

import { expenseSearchDateError } from "./expense-search"

describe("expenseSearchDateError", () => {
  it("rejects a To date before From", () => {
    expect(
      expenseSearchDateError({ dateFrom: "2026-10-02", dateTo: "2026-10-01" })
    ).toBe("The To date must be on or after the From date.")
  })

  it.each([
    ["", ""],
    ["2026-10-01", ""],
    ["", "2026-10-01"],
    ["2026-10-01", "2026-10-01"],
    ["2026-10-01", "2026-10-02"],
  ])("accepts the range %s to %s", (dateFrom, dateTo) => {
    expect(expenseSearchDateError({ dateFrom, dateTo })).toBeNull()
  })
})
