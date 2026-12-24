import {
  EMPTY_EXPENSE_SEARCH_FILTERS,
  type ExpenseSearchFilters,
} from "@chipin/core/expense-search"
import { describe, expect, it } from "vitest"

import {
  activeExpenseFilterChips,
  csvExportHref,
  expenseListFilters,
  expensesSearchParams,
  parseExpensesSearch,
  removeExpenseFilter,
} from "./expenses-search"

describe("parseExpensesSearch", () => {
  it("reads every filter from the URL", () => {
    const filters = parseExpensesSearch(
      new URLSearchParams(
        "q=pizza&group=g1&person=p1&category=dining&from=2026-11-01&to=2026-11-30&kind=payment&deleted=1"
      )
    )

    expect(filters).toEqual({
      category: "dining",
      dateFrom: "2026-11-01",
      dateTo: "2026-11-30",
      groupId: "g1",
      includeDeleted: true,
      kind: "payment",
      personId: "p1",
      q: "pizza",
    })
  })

  it("drops values the API would reject", () => {
    const filters = parseExpensesSearch(
      new URLSearchParams(
        "kind=refund&from=lastweek&to=2026-13-40&deleted=maybe"
      )
    )

    expect(filters.kind).toBe("")
    expect(filters.dateFrom).toBe("")
    expect(filters.dateTo).toBe("")
    expect(filters.includeDeleted).toBe(false)
  })
})

describe("expensesSearchParams", () => {
  it("omits defaults and round-trips the rest", () => {
    const filters: ExpenseSearchFilters = {
      ...EMPTY_EXPENSE_SEARCH_FILTERS,
      category: "dining",
      groupId: "g1",
      includeDeleted: true,
      kind: "expense",
      q: "pizza",
    }

    expect(expensesSearchParams(filters).toString()).toBe(
      "q=pizza&group=g1&category=dining&kind=expense&deleted=1"
    )
    expect(parseExpensesSearch(expensesSearchParams(filters))).toEqual(filters)
    expect(expensesSearchParams(EMPTY_EXPENSE_SEARCH_FILTERS).toString()).toBe(
      ""
    )
  })
})

describe("expenseListFilters", () => {
  it("maps the URL filters onto the list endpoint", () => {
    expect(
      expenseListFilters({
        ...EMPTY_EXPENSE_SEARCH_FILTERS,
        dateFrom: "2026-11-01",
        groupId: "g1",
        includeDeleted: true,
        personId: "p1",
        q: "  pizza  ",
      })
    ).toEqual({
      date_from: "2026-11-01",
      group_id: "g1",
      include_deleted: true,
      person_id: "p1",
      q: "pizza",
    })
  })

  it("never sends reversed dates from a direct link to the list endpoint", () => {
    const filters = parseExpensesSearch(
      new URLSearchParams("q=rent&from=2026-10-02&to=2026-10-01")
    )

    expect(filters.dateTo).toBe("2026-10-01")
    expect(expenseListFilters(filters)).toMatchObject({
      date_from: undefined,
      date_to: undefined,
      q: "rent",
    })
  })

  it("omits every empty filter", () => {
    expect(expenseListFilters(EMPTY_EXPENSE_SEARCH_FILTERS)).toEqual({
      category: undefined,
      date_from: undefined,
      date_to: undefined,
      group_id: undefined,
      include_deleted: undefined,
      kind: undefined,
      person_id: undefined,
      q: undefined,
    })
  })
})

const names = {
  categories: new Map([["dining", "Dining"]]),
  groups: new Map([["g1", "Maple Street"]]),
  people: new Map([["p1", "Alex Chen"]]),
}

describe("activeExpenseFilterChips", () => {
  it("names every active filter and leaves the search text out", () => {
    expect(
      activeExpenseFilterChips(
        {
          ...EMPTY_EXPENSE_SEARCH_FILTERS,
          category: "dining",
          groupId: "g1",
          includeDeleted: true,
          kind: "payment",
          personId: "p1",
          q: "pizza",
        },
        names
      )
    ).toEqual([
      { key: "group", label: "Maple Street" },
      { key: "person", label: "with Alex Chen" },
      { key: "category", label: "Dining" },
      { key: "kind", label: "Payments" },
      { key: "includeDeleted", label: "includes deleted" },
    ])
  })

  it("folds the date range into one chip", () => {
    expect(
      activeExpenseFilterChips(
        {
          ...EMPTY_EXPENSE_SEARCH_FILTERS,
          dateFrom: "2026-11-01",
          dateTo: "2026-11-30",
        },
        names
      )
    ).toEqual([{ key: "dateRange", label: "Nov 1 – Nov 30" }])
    expect(
      activeExpenseFilterChips(
        { ...EMPTY_EXPENSE_SEARCH_FILTERS, dateFrom: "2026-11-01" },
        names
      )
    ).toEqual([{ key: "dateRange", label: "since Nov 1" }])
    expect(
      activeExpenseFilterChips(
        { ...EMPTY_EXPENSE_SEARCH_FILTERS, dateTo: "2026-11-30" },
        names
      )
    ).toEqual([{ key: "dateRange", label: "until Nov 30" }])
  })

  it("falls back to a plain word when a name is unknown", () => {
    expect(
      activeExpenseFilterChips(
        { ...EMPTY_EXPENSE_SEARCH_FILTERS, groupId: "gone", personId: "gone" },
        names
      )
    ).toEqual([
      { key: "group", label: "Group" },
      { key: "person", label: "with someone" },
    ])
  })

  it("shows nothing for an empty filter set", () => {
    expect(
      activeExpenseFilterChips(EMPTY_EXPENSE_SEARCH_FILTERS, names)
    ).toEqual([])
  })
})

describe("removeExpenseFilter", () => {
  const filters: ExpenseSearchFilters = {
    ...EMPTY_EXPENSE_SEARCH_FILTERS,
    category: "dining",
    dateFrom: "2026-11-01",
    dateTo: "2026-11-30",
    groupId: "g1",
    includeDeleted: true,
    kind: "payment",
    personId: "p1",
    q: "pizza",
  }

  it("clears only the filter the chip stands for", () => {
    expect(removeExpenseFilter(filters, "group")).toEqual({
      ...filters,
      groupId: "",
    })
    expect(removeExpenseFilter(filters, "includeDeleted")).toEqual({
      ...filters,
      includeDeleted: false,
    })
  })

  it("clears both ends of the date range", () => {
    expect(removeExpenseFilter(filters, "dateRange")).toEqual({
      ...filters,
      dateFrom: "",
      dateTo: "",
    })
  })
})

describe("csvExportHref", () => {
  it("exports the current group or everything", () => {
    expect(csvExportHref(EMPTY_EXPENSE_SEARCH_FILTERS)).toBe(
      "/v1/export/expenses.csv"
    )
    expect(
      csvExportHref({ ...EMPTY_EXPENSE_SEARCH_FILTERS, groupId: "g 1" })
    ).toBe("/v1/export/expenses.csv?group_id=g%201")
  })
})
