import type { Expense, Person } from "./generated/model"

export type PaymentDetails = {
  amountLabel: "You paid" | "You received" | null
  sender: Person | null
  receiver: Person | null
}

export const paymentDetails = (
  expense: Pick<Expense, "kind" | "payers" | "shares">,
  meId: string
): PaymentDetails | null => {
  if (expense.kind !== "payment") {
    return null
  }

  const sender = expense.payers?.[0]?.person ?? null
  const receiver = expense.shares?.[0]?.person ?? null
  const amountLabel =
    sender?.id === meId
      ? "You paid"
      : receiver?.id === meId
        ? "You received"
        : null
  return { amountLabel, receiver, sender }
}
