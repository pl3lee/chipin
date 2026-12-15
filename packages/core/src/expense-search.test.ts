import { describe, expect, it } from "vitest"

import {
  clearExpenseSearchFilters,
  clearExpenseSearchText,
  deletedExpenseLabel,
  type ExpenseSearchFilterValues,
  expenseSearchDateError,
  expenseSearchEmptyActions,
  expenseSearchEmptyDescription,
  expenseSearchEmptyTitle,
  expenseSearchPeopleFilterLabel,
  expenseSearchPeopleHint,
  expenseSearchPlaceholder,
} from "./expense-search"

const filters = (
  overrides: Partial<ExpenseSearchFilterValues> = {}
): ExpenseSearchFilterValues => ({
  category: "dining",
  dateFrom: "2026-10-01",
  dateTo: "2026-10-31",
  groupId: "group-1",
  includeDeleted: true,
  kind: "expense",
  personId: "person-1",
  q: "tacos",
  ...overrides,
})

describe("expense search copy", () => {
  it("names the search scope and the people filter", () => {
    expect(expenseSearchPlaceholder).toBe("Search descriptions and notes")
    expect(expenseSearchPeopleHint).toBe("Looking for a person?")
    expect(expenseSearchPeopleFilterLabel).toBe("Filter by people")
  })

  it("words the filtered empty state and the deleted marker", () => {
    expect(expenseSearchEmptyTitle).toBe("No matching expenses")
    expect(expenseSearchEmptyDescription).toBe(
      "Try another search or clear the filters."
    )
    expect(deletedExpenseLabel).toBe("In the bin")
  })
})

describe("clearExpenseSearchText", () => {
  it("removes only the search text and keeps every filter", () => {
    expect(clearExpenseSearchText(filters())).toEqual(filters({ q: "" }))
  })
})

describe("clearExpenseSearchFilters", () => {
  it("removes every filter and keeps the search text", () => {
    expect(clearExpenseSearchFilters(filters())).toEqual({
      category: "",
      dateFrom: "",
      dateTo: "",
      groupId: "",
      includeDeleted: false,
      kind: "",
      personId: "",
      q: "tacos",
    })
  })
})

describe("expenseSearchEmptyActions", () => {
  it("offers Clear search only with search text and Clear filters only with a filter", () => {
    expect(expenseSearchEmptyActions(filters())).toEqual({
      clearFilters: true,
      clearSearch: true,
    })
    expect(
      expenseSearchEmptyActions(
        filters({
          category: "",
          dateFrom: "",
          dateTo: "",
          groupId: "",
          includeDeleted: false,
          kind: "",
          personId: "",
        })
      )
    ).toEqual({ clearFilters: false, clearSearch: true })
    expect(expenseSearchEmptyActions(filters({ q: "  " }))).toEqual({
      clearFilters: true,
      clearSearch: false,
    })
    expect(
      expenseSearchEmptyActions(
        filters({
          category: "",
          dateFrom: "",
          dateTo: "",
          groupId: "",
          includeDeleted: false,
          kind: "",
          personId: "",
          q: "",
        })
      )
    ).toEqual({ clearFilters: false, clearSearch: false })
  })
})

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
