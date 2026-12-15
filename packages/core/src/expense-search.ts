export const expenseSearchPlaceholder = "Search descriptions and notes"
export const expenseSearchShortPlaceholder = "Search expenses"

export const expenseSearchPeopleHint = "Looking for a person?"

export const expenseSearchPeopleFilterLabel = "Filter by people"

export const expenseSearchEmptyTitle = "No matching expenses"

export const expenseSearchEmptyDescription =
  "Try another search or clear the filters."

export const expenseSearchClearSearchLabel = "Clear search"

export const expenseSearchClearFiltersLabel = "Clear filters"

export const deletedExpenseLabel = "In the bin"

const expenseSearchDateErrorText =
  "The To date must be on or after the From date."

export const expenseSearchDateError = ({
  dateFrom,
  dateTo,
}: {
  dateFrom: string
  dateTo: string
}): string | null =>
  dateFrom !== "" && dateTo !== "" && dateFrom > dateTo
    ? expenseSearchDateErrorText
    : null

export type ExpenseKind = "" | "conversion" | "expense" | "payment"

export const EXPENSE_KINDS = ["conversion", "expense", "payment"] as const

export const isExpenseKind = (
  value: string
): value is Exclude<ExpenseKind, ""> =>
  (EXPENSE_KINDS as readonly string[]).includes(value)

export type ExpenseSearchFilters = {
  category: string
  dateFrom: string
  dateTo: string
  groupId: string
  includeDeleted: boolean
  kind: ExpenseKind
  personId: string
  q: string
}

export const EMPTY_EXPENSE_SEARCH_FILTERS: ExpenseSearchFilters = {
  category: "",
  dateFrom: "",
  dateTo: "",
  groupId: "",
  includeDeleted: false,
  kind: "",
  personId: "",
  q: "",
}

export const clearExpenseSearchText = (
  filters: ExpenseSearchFilters
): ExpenseSearchFilters => ({ ...filters, q: "" })

export const clearExpenseSearchFilters = (
  filters: ExpenseSearchFilters
): ExpenseSearchFilters => ({
  ...EMPTY_EXPENSE_SEARCH_FILTERS,
  q: filters.q,
})

export const expenseSearchHasFilters = (
  filters: ExpenseSearchFilters
): boolean =>
  (
    Object.keys(EMPTY_EXPENSE_SEARCH_FILTERS) as (keyof ExpenseSearchFilters)[]
  ).some(
    (key) => key !== "q" && filters[key] !== EMPTY_EXPENSE_SEARCH_FILTERS[key]
  )

const expenseSearchHasSearchText = (filters: { q: string }): boolean =>
  filters.q.trim() !== ""

export const expenseSearchIsFiltered = (
  filters: ExpenseSearchFilters
): boolean =>
  expenseSearchHasFilters(filters) || expenseSearchHasSearchText(filters)

export const expenseSearchEmptyActions = (
  filters: ExpenseSearchFilters
): { clearFilters: boolean; clearSearch: boolean } => ({
  clearFilters: expenseSearchHasFilters(filters),
  clearSearch: expenseSearchHasSearchText(filters),
})
