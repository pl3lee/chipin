export const expenseSearchDateError = ({
  dateFrom,
  dateTo,
}: {
  dateFrom: string
  dateTo: string
}): string | null =>
  dateFrom !== "" && dateTo !== "" && dateFrom > dateTo
    ? "The To date must be on or after the From date."
    : null
