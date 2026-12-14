import type { Expense, Person } from "./generated/model"

export type PaymentDetails = {
  effectLabel: "You paid" | "You received" | null
  effectTone: "owe" | "owed" | null
  receiver: Person | null
  sender: Person | null
  title: string
}

const firstName = (
  person: Person | null,
  meId: string,
  fallback: string
): string => {
  if (!person) {
    return fallback
  }
  if (person.id === meId) {
    return "You"
  }
  const name = person.name.trim().split(/\s+/)[0]
  return name === "" || name === undefined ? fallback : name
}

/**
 * The detail for a payment: sender is payers[0], receiver shares[0]. The title
 * is "<sender> paid you", "You paid <receiver>" or "<sender> paid <receiver>"
 * (first names; "You" for me) and the effect is null for a third party.
 */
export const paymentDetails = (
  expense: Pick<Expense, "kind" | "payers" | "shares">,
  meId: string
): PaymentDetails | null => {
  if (expense.kind !== "payment") {
    return null
  }

  const sender = expense.payers?.[0]?.person ?? null
  const receiver = expense.shares?.[0]?.person ?? null
  const effectLabel =
    sender?.id === meId
      ? ("You paid" as const)
      : receiver?.id === meId
        ? ("You received" as const)
        : null
  const effectTone =
    effectLabel === "You paid"
      ? ("owe" as const)
      : effectLabel === "You received"
        ? ("owed" as const)
        : null
  const title =
    sender === null && receiver === null
      ? "Payment"
      : sender?.id === meId
        ? `You paid ${firstName(receiver, meId, "someone")}`
        : receiver?.id === meId
          ? `${firstName(sender, meId, "Someone")} paid you`
          : `${firstName(sender, meId, "Someone")} paid ${firstName(receiver, meId, "someone")}`
  return { effectLabel, effectTone, receiver, sender, title }
}
