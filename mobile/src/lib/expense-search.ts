import {
  type ExpenseKind,
  type ExpenseSearchFilters,
  expenseSearchDateError,
  isExpenseKind,
} from "@chipin/core/expense-search"
import type {
  Expense,
  GetV1ExpensesParams,
  GetV1ExportExpensesCsvParams,
} from "@chipin/core/generated/model"

import { formatShortDate } from "./date"

export type ExpenseSearchRouteParams = Record<
  string,
  string | string[] | undefined
>

export type ExpenseSearchDateField = "dateFrom" | "dateTo"

type ExpenseSearchDates = Pick<ExpenseSearchFilters, ExpenseSearchDateField>

type ExpenseSearchState = {
  applied: ExpenseSearchFilters
  invalidDates: (ExpenseSearchDates & { field: ExpenseSearchDateField }) | null
}

export const updateExpenseSearchDates = (
  state: ExpenseSearchState,
  field: ExpenseSearchDateField,
  value: string
): ExpenseSearchState => {
  const { applied, invalidDates } = state
  const { dateFrom, dateTo } = invalidDates ?? applied
  const dates = { dateFrom, dateTo, [field]: value }

  return expenseSearchDateError(dates)
    ? { applied, invalidDates: { ...dates, field } }
    : { applied: { ...applied, ...dates }, invalidDates: null }
}

export const initialExpenseSearchState = (
  params: ExpenseSearchRouteParams
): ExpenseSearchState => {
  const filters = parseExpenseSearchParams(params)
  return updateExpenseSearchDates(
    { applied: { ...filters, dateTo: "" }, invalidDates: null },
    "dateTo",
    filters.dateTo
  )
}

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

const isDateValue = (value: string): boolean => {
  const match = DATE_PATTERN.exec(value)
  if (!match) {
    return false
  }
  const month = Number(match[2])
  const day = Number(match[3])
  return month >= 1 && month <= 12 && day >= 1 && day <= 31
}

const stringParam = (params: ExpenseSearchRouteParams, key: string): string => {
  const value = params[key]
  const first = Array.isArray(value) ? value[0] : value
  return (first ?? "").trim()
}

export const parseExpenseSearchParams = (
  params: ExpenseSearchRouteParams
): ExpenseSearchFilters => {
  const kind = stringParam(params, "kind")
  const dateFrom = stringParam(params, "dateFrom")
  const dateTo = stringParam(params, "dateTo")
  const deleted = stringParam(params, "includeDeleted")

  return {
    category: stringParam(params, "category"),
    dateFrom: isDateValue(dateFrom) ? dateFrom : "",
    dateTo: isDateValue(dateTo) ? dateTo : "",
    groupId: stringParam(params, "groupId"),
    includeDeleted: deleted === "1" || deleted === "true",
    kind: isExpenseKind(kind) ? kind : "",
    personId: stringParam(params, "personId"),
    q: stringParam(params, "q"),
  }
}

export const expenseListParams = (
  filters: ExpenseSearchFilters
): GetV1ExpensesParams => {
  const q = filters.q.trim()

  return {
    category: filters.category === "" ? undefined : filters.category,
    date_from: isDateValue(filters.dateFrom) ? filters.dateFrom : undefined,
    date_to: isDateValue(filters.dateTo) ? filters.dateTo : undefined,
    group_id: filters.groupId === "" ? undefined : filters.groupId,
    include_deleted: filters.includeDeleted ? true : undefined,
    kind: filters.kind === "" ? undefined : filters.kind,
    person_id: filters.personId === "" ? undefined : filters.personId,
    q: q === "" ? undefined : q,
  }
}

export const expenseCsvParams = (
  filters: ExpenseSearchFilters
): GetV1ExportExpensesCsvParams =>
  filters.groupId === "" ? {} : { group_id: filters.groupId }

export type ExpenseFilterKey =
  | "category"
  | "dateRange"
  | "group"
  | "includeDeleted"
  | "kind"
  | "person"

export type ExpenseFilterChip = {
  key: ExpenseFilterKey
  label: string
}

export type ExpenseFilterNames = {
  categories: ReadonlyMap<string, string>
  groups: ReadonlyMap<string, string>
  people: ReadonlyMap<string, string>
}

const KIND_LABELS: Readonly<Record<Exclude<ExpenseKind, "">, string>> = {
  conversion: "Conversions",
  expense: "Expenses",
  payment: "Payments",
}

const dateRangeLabel = (dateFrom: string, dateTo: string): string => {
  if (dateFrom !== "" && dateTo !== "") {
    return `${formatShortDate(dateFrom)} – ${formatShortDate(dateTo)}`
  }
  if (dateFrom !== "") {
    return `since ${formatShortDate(dateFrom)}`
  }

  return `until ${formatShortDate(dateTo)}`
}

export const expenseFilterChips = (
  filters: ExpenseSearchFilters,
  names: ExpenseFilterNames
): ExpenseFilterChip[] => {
  const chips: ExpenseFilterChip[] = []

  if (filters.groupId !== "") {
    chips.push({
      key: "group",
      label: names.groups.get(filters.groupId) ?? "Group",
    })
  }
  if (filters.personId !== "") {
    chips.push({
      key: "person",
      label: `with ${names.people.get(filters.personId) ?? "someone"}`,
    })
  }
  if (filters.category !== "") {
    chips.push({
      key: "category",
      label: names.categories.get(filters.category) ?? "Category",
    })
  }
  if (filters.dateFrom !== "" || filters.dateTo !== "") {
    chips.push({
      key: "dateRange",
      label: dateRangeLabel(filters.dateFrom, filters.dateTo),
    })
  }
  if (isExpenseKind(filters.kind)) {
    chips.push({ key: "kind", label: KIND_LABELS[filters.kind] })
  }
  if (filters.includeDeleted) {
    chips.push({ key: "includeDeleted", label: "includes deleted" })
  }

  return chips
}

export const removeExpenseFilter = (
  filters: ExpenseSearchFilters,
  key: ExpenseFilterKey
): ExpenseSearchFilters => {
  switch (key) {
    case "category":
      return { ...filters, category: "" }
    case "dateRange":
      return { ...filters, dateFrom: "", dateTo: "" }
    case "group":
      return { ...filters, groupId: "" }
    case "includeDeleted":
      return { ...filters, includeDeleted: false }
    case "kind":
      return { ...filters, kind: "" }
    case "person":
      return { ...filters, personId: "" }
  }
}

const MONTH_PATTERN = /^(\d{4})-(\d{2})$/

const monthFormatter = new Intl.DateTimeFormat("en-US", {
  month: "long",
  timeZone: "UTC",
  year: "numeric",
})

export const formatMonthLabel = (month: string): string => {
  const match = MONTH_PATTERN.exec(month)
  if (!match) {
    return month
  }

  return monthFormatter.format(
    new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1))
  )
}

export type ExpenseMonthGroup = {
  expenses: Expense[]
  label: string
  month: string
}

export const groupExpensesByMonth = (
  expenses: readonly Expense[]
): ExpenseMonthGroup[] => {
  const groups: ExpenseMonthGroup[] = []

  for (const expense of expenses) {
    const month = expense.date.slice(0, 7)
    const current = groups[groups.length - 1]
    if (current && current.month === month) {
      current.expenses.push(expense)
    } else {
      groups.push({
        expenses: [expense],
        label: formatMonthLabel(month),
        month,
      })
    }
  }

  return groups
}
