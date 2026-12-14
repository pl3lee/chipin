import type { Expense } from "@chipin/core/generated/model"

export type ExpenseEffect = {
  label: "Not involved" | "You borrowed" | "You lent"
  tone: "muted" | "owe" | "owed"
}

export const expenseEffect = (
  expense: Expense,
  meId: string
): ExpenseEffect | null => {
  if (expense.kind === "payment") {
    return null
  }
  if (expense.my_effect_minor > 0) {
    return { label: "You lent", tone: "owed" }
  }
  if (expense.my_effect_minor < 0) {
    return { label: "You borrowed", tone: "owe" }
  }

  const involved =
    (expense.payers ?? []).some((payer) => payer.person.id === meId) ||
    (expense.shares ?? []).some((share) => share.person.id === meId)

  return involved ? null : { label: "Not involved", tone: "muted" }
}

export const isPayment = (expense: Expense) => expense.kind === "payment"
