import { EMPTY_EXPENSE_SEARCH_FILTERS } from "@chipin/core/expense-search"
import type { Expense } from "@chipin/core/generated/model"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  expenseCsvParams,
  expenseFilterChips,
  expenseListParams,
  formatMonthLabel,
  groupExpensesByMonth,
  parseExpenseSearchParams,
  removeExpenseFilter,
  updateExpenseSearchDates,
} from "./expense-search"

const expense = (id: string, date: string): Expense => ({
  category: "dining",
  comment_count: 0,
  conversion_id: null,
  created_at: `${date}T12:00:00Z`,
  created_by: {
    avatar_url: "",
    email: null,
    id: "me",
    is_deleted: false,
    is_placeholder: false,
    name: "Sam",
  },
  currency: "USD",
  date,
  deleted_at: null,
  description: "Tacos",
  extras_minor: 0,
  group_id: null,
  group_name: "",
  id,
  items: [],
  kind: "expense",
  my_effect_minor: 0,
  notes: "",
  payers: [],
  rates_date: null,
  receipt_url: null,
  recurring_schedule_id: null,
  repeat: "none",
  shares: [],
  split_method: "equal",
  total_minor: 1200,
  updated_at: `${date}T12:00:00Z`,
  updated_by: {
    avatar_url: "",
    email: null,
    id: "me",
    is_deleted: false,
    is_placeholder: false,
    name: "Sam",
  },
})

const names = {
  categories: new Map([["dining", "Dining out"]]),
  groups: new Map([["group-1", "Maple Street"]]),
  people: new Map([["person-1", "Alex Chen"]]),
}

describe("parseExpenseSearchParams", () => {
  it("reads a deep-linked search", () => {
    expect(
      parseExpenseSearchParams({
        groupId: " group-1 ",
        personId: "person-1",
        q: "tacos",
      })
    ).toEqual({
      ...EMPTY_EXPENSE_SEARCH_FILTERS,
      groupId: "group-1",
      personId: "person-1",
      q: "tacos",
    })
  })

  it("keeps only known kinds and real dates", () => {
    expect(
      parseExpenseSearchParams({
        category: "dining",
        dateFrom: "2024-03-05",
        dateTo: "2024-13-01",
        includeDeleted: "true",
        kind: "payment",
      })
    ).toEqual({
      ...EMPTY_EXPENSE_SEARCH_FILTERS,
      category: "dining",
      dateFrom: "2024-03-05",
      includeDeleted: true,
      kind: "payment",
    })

    expect(
      parseExpenseSearchParams({ kind: "transfer", dateFrom: "March" })
    ).toEqual(EMPTY_EXPENSE_SEARCH_FILTERS)
  })

  it("takes the first of repeated params and the deleted flag", () => {
    expect(
      parseExpenseSearchParams({
        includeDeleted: "1",
        q: ["pizza", "beer"],
      })
    ).toEqual({
      ...EMPTY_EXPENSE_SEARCH_FILTERS,
      includeDeleted: true,
      q: "pizza",
    })
  })
})

describe("updateExpenseSearchDates", () => {
  const applied = {
    ...EMPTY_EXPENSE_SEARCH_FILTERS,
    dateFrom: "2024-03-05",
    dateTo: "2024-03-31",
    kind: "conversion" as const,
  }
  const initial = { applied, invalidDates: null }

  it("keeps the applied range and remembers which invalid field to reopen", () => {
    expect(updateExpenseSearchDates(initial, "dateTo", "2024-03-01")).toEqual({
      applied,
      invalidDates: {
        dateFrom: "2024-03-05",
        dateTo: "2024-03-01",
        field: "dateTo",
      },
    })
  })

  it("applies a corrected range using the other date from the draft", () => {
    const invalid = updateExpenseSearchDates(initial, "dateFrom", "2024-04-01")
    expect(updateExpenseSearchDates(invalid, "dateTo", "2024-04-30")).toEqual({
      applied: { ...applied, dateFrom: "2024-04-01", dateTo: "2024-04-30" },
      invalidDates: null,
    })
  })

  it("recovers an open-ended range when the conflicting date is cleared", () => {
    const invalid = updateExpenseSearchDates(initial, "dateTo", "2024-03-01")
    expect(updateExpenseSearchDates(invalid, "dateTo", "")).toEqual({
      applied: { ...applied, dateTo: "" },
      invalidDates: null,
    })
  })
})

describe("expenseListParams", () => {
  it("maps filters to the API query and drops blanks", () => {
    expect(expenseListParams(EMPTY_EXPENSE_SEARCH_FILTERS)).toEqual({
      category: undefined,
      date_from: undefined,
      date_to: undefined,
      group_id: undefined,
      include_deleted: undefined,
      kind: undefined,
      person_id: undefined,
      q: undefined,
    })

    expect(
      expenseListParams({
        ...EMPTY_EXPENSE_SEARCH_FILTERS,
        category: "dining",
        dateFrom: "2024-03-05",
        dateTo: "2024-03-31",
        groupId: "group-1",
        includeDeleted: true,
        kind: "expense",
        personId: "person-1",
        q: "  tacos  ",
      })
    ).toEqual({
      category: "dining",
      date_from: "2024-03-05",
      date_to: "2024-03-31",
      group_id: "group-1",
      include_deleted: true,
      kind: "expense",
      person_id: "person-1",
      q: "tacos",
    })
  })

  it("does not send a malformed date", () => {
    const params = expenseListParams({
      ...EMPTY_EXPENSE_SEARCH_FILTERS,
      dateFrom: "2024-02-31",
    })

    expect(params.date_from).toBe("2024-02-31")
    expect(
      expenseListParams({
        ...EMPTY_EXPENSE_SEARCH_FILTERS,
        dateFrom: "yesterday",
      }).date_from
    ).toBeUndefined()
  })
})

describe("expenseCsvParams", () => {
  it("exports every expense unless a group narrows it", () => {
    expect(expenseCsvParams(EMPTY_EXPENSE_SEARCH_FILTERS)).toEqual({})
    expect(
      expenseCsvParams({
        ...EMPTY_EXPENSE_SEARCH_FILTERS,
        groupId: "group-1",
        q: "tacos",
      })
    ).toEqual({ group_id: "group-1" })
  })
})

describe("expenseFilterChips", () => {
  beforeEach(() => {
    vi.setSystemTime(new Date(2026, 2, 20))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("names each active filter", () => {
    expect(
      expenseFilterChips(
        {
          ...EMPTY_EXPENSE_SEARCH_FILTERS,
          category: "dining",
          dateFrom: "2024-03-05",
          dateTo: "2024-03-31",
          groupId: "group-1",
          includeDeleted: true,
          kind: "payment",
          personId: "person-1",
        },
        names
      )
    ).toEqual([
      { key: "group", label: "Maple Street" },
      { key: "person", label: "with Alex Chen" },
      { key: "category", label: "Dining out" },
      { key: "dateRange", label: "Mar 5, 2024 – Mar 31, 2024" },
      { key: "kind", label: "Payments" },
      { key: "includeDeleted", label: "includes deleted" },
    ])
  })

  it("falls back when a name is unknown", () => {
    expect(
      expenseFilterChips(
        {
          ...EMPTY_EXPENSE_SEARCH_FILTERS,
          category: "unknown",
          groupId: "unknown",
          personId: "unknown",
        },
        names
      ).map((chip) => chip.label)
    ).toEqual(["Group", "with someone", "Category"])
  })

  it("labels an open-ended date range", () => {
    expect(
      expenseFilterChips(
        { ...EMPTY_EXPENSE_SEARCH_FILTERS, dateFrom: "2024-03-05" },
        names
      ).map((chip) => chip.label)
    ).toEqual(["since Mar 5, 2024"])
    expect(
      expenseFilterChips(
        { ...EMPTY_EXPENSE_SEARCH_FILTERS, dateTo: "2024-03-05" },
        names
      ).map((chip) => chip.label)
    ).toEqual(["until Mar 5, 2024"])
  })

  it("is empty for the default search", () => {
    expect(expenseFilterChips(EMPTY_EXPENSE_SEARCH_FILTERS, names)).toEqual([])
  })
})

describe("removeExpenseFilter", () => {
  it("clears only the chosen filter", () => {
    const filters = {
      ...EMPTY_EXPENSE_SEARCH_FILTERS,
      category: "dining",
      dateFrom: "2024-03-05",
      dateTo: "2024-03-31",
      groupId: "group-1",
      includeDeleted: true,
      kind: "expense" as const,
      personId: "person-1",
      q: "tacos",
    }

    expect(removeExpenseFilter(filters, "dateRange")).toEqual({
      ...filters,
      dateFrom: "",
      dateTo: "",
    })
    expect(removeExpenseFilter(filters, "includeDeleted").includeDeleted).toBe(
      false
    )
    expect(removeExpenseFilter(filters, "kind").kind).toBe("")
    expect(removeExpenseFilter(filters, "person").personId).toBe("")
  })
})

describe("groupExpensesByMonth", () => {
  it("labels each month and keeps the server order", () => {
    const groups = groupExpensesByMonth([
      expense("one", "2024-11-24"),
      expense("two", "2024-11-02"),
      expense("three", "2024-10-31"),
    ])

    expect(groups.map((group) => group.label)).toEqual([
      "November 2024",
      "October 2024",
    ])
    expect(groups[0]?.expenses.map((entry) => entry.id)).toEqual(["one", "two"])
    expect(groups[1]?.expenses.map((entry) => entry.id)).toEqual(["three"])
  })

  it("has no groups without expenses", () => {
    expect(groupExpensesByMonth([])).toEqual([])
  })

  it("leaves an unknown month alone", () => {
    expect(formatMonthLabel("2024-11")).toBe("November 2024")
    expect(formatMonthLabel("whenever")).toBe("whenever")
  })
})
