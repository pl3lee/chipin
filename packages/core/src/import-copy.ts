const counted = (count: number, one: string, many: string): string =>
  `${count} ${count === 1 ? one : many}`

const countLabel = (rowCount: number, paymentCount: number): string => {
  const expenses = counted(rowCount - paymentCount, "expense", "expenses")
  const payments =
    paymentCount > 0
      ? ` and ${counted(paymentCount, "payment", "payments")}`
      : ""

  return `${expenses}${payments}`
}

export const importButtonLabel = (
  rowCount: number,
  paymentCount: number
): string => `Import ${countLabel(rowCount, paymentCount)}`

export const importedLabel = (rowCount: number, paymentCount: number): string =>
  `Imported ${countLabel(rowCount, paymentCount)}`

export const splitImportError = (
  detail: string
): { title: string; body: string } => {
  const end = detail.indexOf(". ")
  if (end < 0) {
    return { title: detail, body: "" }
  }

  return { body: detail.slice(end + 2).trim(), title: detail.slice(0, end + 1) }
}
