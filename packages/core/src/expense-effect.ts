import type { Expense } from "./generated/model"
import { paymentDetails } from "./payment"

export type ExpenseEffect = {
  label: string
  tone: "muted" | "owe" | "owed"
}

export const expenseEffect = (
  expense: Pick<Expense, "kind" | "my_effect_minor" | "payers" | "shares">,
  meId: string
): ExpenseEffect | null => {
  const payment = paymentDetails(expense, meId)
  if (payment) {
    return payment.effectLabel
      ? { label: payment.effectLabel, tone: payment.effectTone ?? "muted" }
      : null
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
