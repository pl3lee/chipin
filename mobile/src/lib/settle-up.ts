import { todayISO } from "@chipin/core/date"
import type { PaymentBody, Person } from "@chipin/core/generated/model"
import { parseAmount } from "@chipin/core/money"

export type SuggestionPhrase = {
  afterName: string
  beforeName: string
  iOwe: boolean
}

export const suggestionPhrase = (
  fromId: string,
  meId: string
): SuggestionPhrase => {
  if (fromId === meId) {
    return { afterName: "", beforeName: "You owe", iOwe: true }
  }

  return { afterName: "owes you", beforeName: "", iOwe: false }
}

export const suggestionSentence = (input: {
  fromId: string
  meId: string
  otherName: string
}): string => {
  const phrase = suggestionPhrase(input.fromId, input.meId)
  return [phrase.beforeName, input.otherName, phrase.afterName]
    .filter((part) => part !== "")
    .join(" ")
}

export const offsetDateISO = (days: number, now: Date = new Date()): string => {
  const shifted = new Date(now)
  shifted.setDate(shifted.getDate() + days)
  return todayISO(shifted)
}

export const paymentPeople = (input: {
  me: Person | null
  people: readonly Person[] | null | undefined
}): Person[] => {
  const byId = new Map<string, Person>()
  if (input.me) {
    byId.set(input.me.id, input.me)
  }
  for (const person of input.people ?? []) {
    byId.set(person.id, person)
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

  const amount = parseAmount(draft.amount, draft.currency)
  if (!amount.ok) {
    return { ok: false, message: amount.message }
  }

  return {
    ok: true,
    body: {
      amount_minor: amount.minor,
      currency: draft.currency,
      date: draft.date,
      from_person_id: draft.fromId,
      notes: draft.notes.trim(),
      to_person_id: draft.toId,
      ...(groupId ? { group_id: groupId } : {}),
    },
  }
}
