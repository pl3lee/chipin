import { evaluateAmountExpression } from "./amount-expression"
import type { PaymentBody, Person } from "./generated/model"

export type SuggestionPhrase = {
  afterName: string
  beforeName: string
  iOwe: boolean
}

export type SuggestionLine = SuggestionPhrase & {
  other: Person
}

export const suggestionLine = (
  suggestion: { from: Person; to: Person },
  meId: string
): SuggestionLine => {
  const phrase: SuggestionPhrase =
    suggestion.from.id === meId
      ? { afterName: "", beforeName: "You owe", iOwe: true }
      : { afterName: "owes you", beforeName: "", iOwe: false }
  return {
    ...phrase,
    other: phrase.iOwe ? suggestion.to : suggestion.from,
  }
}

export type PaymentPeopleInput = {
  me: Person | null
  payment?: {
    payers?: readonly { person: Person }[] | null
    shares?: readonly { person: Person }[] | null
  } | null
  people: readonly Person[] | null | undefined
}

export const paymentPeople = (input: PaymentPeopleInput): Person[] => {
  const byId = new Map<string, Person>()
  if (input.me) {
    byId.set(input.me.id, input.me)
  }
  for (const person of input.people ?? []) {
    byId.set(person.id, person)
  }
  for (const payer of input.payment?.payers ?? []) {
    byId.set(payer.person.id, payer.person)
  }
  for (const share of input.payment?.shares ?? []) {
    byId.set(share.person.id, share.person)
  }

  return [...byId.values()].sort((left, right) =>
    left.name.localeCompare(right.name)
  )
}

export type PaymentDraft = {
  amount: string
  currency: string
  date: string
  fromId: string
  notes: string
  toId: string
}

export type PaymentDraftCheck =
  | { ok: true; body: PaymentBody }
  | { ok: false; message: string }

export const validatePaymentDraft = (
  draft: PaymentDraft,
  groupId: string | null
): PaymentDraftCheck => {
  if (draft.fromId === "" || draft.toId === "") {
    return {
      ok: false,
      message: "Choose who paid and who received the payment.",
    }
  }

  if (draft.fromId === draft.toId) {
    return { ok: false, message: "A payment needs two different people." }
  }

  const amount = evaluateAmountExpression(draft.amount, draft.currency)
  if (!amount.ok) {
    return {
      ok: false,
      message:
        amount.error.code === "empty"
          ? "Enter an amount such as 12.40."
          : amount.error.code === "not_positive"
            ? "Enter an amount greater than zero."
            : amount.error.message,
    }
  }

  return {
    ok: true,
    body: {
      amount_minor: amount.amountMinor,
      currency: draft.currency,
      date: draft.date,
      from_person_id: draft.fromId,
      notes: draft.notes.trim(),
      to_person_id: draft.toId,
      ...(groupId ? { group_id: groupId } : {}),
    },
  }
}
