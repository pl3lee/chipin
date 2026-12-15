import { describe, expect, it } from "vitest"

import {
  clearExpenseSearchFilters,
  clearExpenseSearchText,
  EMPTY_EXPENSE_SEARCH_FILTERS,
  type ExpenseSearchFilters,
  expenseSearchDateError,
  expenseSearchEmptyActions,
  expenseSearchHasFilters,
  expenseSearchIsFiltered,
  isExpenseKind,
} from "./expense-search"

const filters = (
  overrides: Partial<ExpenseSearchFilters> = {}
): ExpenseSearchFilters => ({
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

describe("clearExpenseSearchText", () => {
  it("removes only the search text and keeps every filter", () => {
    expect(clearExpenseSearchText(filters())).toEqual(filters({ q: "" }))
  })
})

describe("clearExpenseSearchFilters", () => {
  it("removes every filter and keeps the search text", () => {
    expect(clearExpenseSearchFilters(filters())).toEqual({
      ...EMPTY_EXPENSE_SEARCH_FILTERS,
      q: "tacos",
    })
  })
})

describe("expenseSearchHasFilters", () => {
  it("is true only when a filter differs from the empty filters, ignoring search text", () => {
    expect(expenseSearchHasFilters(filters())).toBe(true)
    expect(
      expenseSearchHasFilters({ ...EMPTY_EXPENSE_SEARCH_FILTERS, q: "tacos" })
    ).toBe(false)
    expect(expenseSearchHasFilters(EMPTY_EXPENSE_SEARCH_FILTERS)).toBe(false)
  })
})

describe("expenseSearchIsFiltered", () => {
  it("is true with a filter or with search text", () => {
    expect(expenseSearchIsFiltered(filters())).toBe(true)
    expect(
      expenseSearchIsFiltered({ ...EMPTY_EXPENSE_SEARCH_FILTERS, q: "tacos" })
    ).toBe(true)
    expect(expenseSearchIsFiltered(EMPTY_EXPENSE_SEARCH_FILTERS)).toBe(false)
    expect(
      expenseSearchIsFiltered({ ...EMPTY_EXPENSE_SEARCH_FILTERS, q: "  " })
    ).toBe(false)
  })
})

describe("isExpenseKind", () => {
  it("accepts only the expense kinds", () => {
    expect(isExpenseKind("expense")).toBe(true)
    expect(isExpenseKind("payment")).toBe(true)
    expect(isExpenseKind("conversion")).toBe(true)
    expect(isExpenseKind("")).toBe(false)
    expect(isExpenseKind("refund")).toBe(false)
  })
})

describe("expenseSearchEmptyActions", () => {
  it("offers Clear search only with search text and Clear filters only with a filter", () => {
    expect(expenseSearchEmptyActions(filters())).toEqual({
      clearFilters: true,
      clearSearch: true,
    })
    expect(
      expenseSearchEmptyActions({
        ...EMPTY_EXPENSE_SEARCH_FILTERS,
        q: "tacos",
      })
    ).toEqual({ clearFilters: false, clearSearch: true })
    expect(expenseSearchEmptyActions(filters({ q: "  " }))).toEqual({
      clearFilters: true,
      clearSearch: false,
    })
    expect(expenseSearchEmptyActions(EMPTY_EXPENSE_SEARCH_FILTERS)).toEqual({
      clearFilters: false,
      clearSearch: false,
    })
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
