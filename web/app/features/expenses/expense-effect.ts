import type { Expense } from "@chipin/core/generated/model"

export type ExpenseEffect = {
  label: string
  tone: "muted" | "owe" | "owed"
}

const includesMe = (
  entries: readonly { person: { id: string } }[] | null,
  meId: string
) => (entries ?? []).some((entry) => entry.person.id === meId)

export const expenseEffect = (
  expense: Expense,
  meId: string
): ExpenseEffect | null => {
  if (expense.kind === "payment") {
    return null
  }
  if (expense.my_effect_minor > 0) {
    return { label: "you lent", tone: "owed" }
  }
  if (expense.my_effect_minor < 0) {
    return { label: "you borrowed", tone: "owe" }
  }
  if (includesMe(expense.payers, meId) || includesMe(expense.shares, meId)) {
    return null
  }

  return { label: "not involved", tone: "muted" }
}
