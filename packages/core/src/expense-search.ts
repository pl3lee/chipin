export const expenseSearchPlaceholder = "Search descriptions and notes"

export const expenseSearchPeopleHint = "Looking for a person?"

export const expenseSearchPeopleFilterLabel = "Filter by people"

export const expenseSearchEmptyTitle = "No matching expenses"

export const expenseSearchEmptyDescription =
  "Try another search or clear the filters."

export const expenseSearchClearSearchLabel = "Clear search"

export const expenseSearchClearFiltersLabel = "Clear filters"

export const deletedExpenseLabel = "In the bin"

export const expenseSearchDateErrorText =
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

export type ExpenseSearchFilterValues = {
  category: string
  dateFrom: string
  dateTo: string
  groupId: string
  includeDeleted: boolean
  kind: string
  personId: string
  q: string
}

export const clearExpenseSearchText = <Filters extends { q: string }>(
  filters: Filters
): Filters => ({ ...filters, q: "" })

export const clearExpenseSearchFilters = <
  Filters extends Omit<ExpenseSearchFilterValues, "q"> & { q: string },
>(
  filters: Filters
): Filters => ({
  ...filters,
  category: "",
  dateFrom: "",
  dateTo: "",
  groupId: "",
  includeDeleted: false,
  kind: "",
  personId: "",
})

export const expenseSearchHasFilters = (
  filters: Omit<ExpenseSearchFilterValues, "q">
): boolean =>
  filters.category !== "" ||
  filters.dateFrom !== "" ||
  filters.dateTo !== "" ||
  filters.groupId !== "" ||
  filters.includeDeleted ||
  filters.kind !== "" ||
  filters.personId !== ""

export const expenseSearchHasSearchText = (filters: { q: string }): boolean =>
  filters.q.trim() !== ""

export const expenseSearchEmptyActions = (
  filters: ExpenseSearchFilterValues
): { clearFilters: boolean; clearSearch: boolean } => ({
  clearFilters: expenseSearchHasFilters(filters),
  clearSearch: expenseSearchHasSearchText(filters),
})
