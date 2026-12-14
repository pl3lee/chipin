import { evaluateAmountExpression } from "./amount-expression"
import type { PaymentBody, Person } from "./generated/model"
import { formatMoney } from "./money"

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
  groupId: string | null,
  meId?: string
): PaymentDraftCheck => {
  if (draft.fromId === "" || draft.toId === "") {
    const paidByMe =
      meId !== undefined && draft.fromId === meId && draft.toId === ""
    const paidToMe =
      meId !== undefined && draft.toId === meId && draft.fromId === ""
    return {
      ok: false,
      message:
        paidToMe && !paidByMe
          ? "Pick who paid you"
          : paidByMe
            ? "Pick who you paid"
            : "Choose who paid and who received the payment",
    }
  }

  if (draft.fromId === draft.toId) {
    return { ok: false, message: "A payment needs two different people" }
  }

  const amount = evaluateAmountExpression(draft.amount, draft.currency)
  if (!amount.ok) {
    return {
      ok: false,
      message:
        amount.error.code === "empty"
          ? "Enter an amount to continue"
          : amount.error.code === "not_positive"
            ? "Enter an amount greater than zero"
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

export const pairBalanceMinor = (
  suggestion: PairDebt,
  meId: string
): number | null => {
  if (suggestion.to.id === meId) {
    return suggestion.amount_minor
  }
  if (suggestion.from.id === meId) {
    return -suggestion.amount_minor
  }
  return null
}

export type PairDebt = {
  amount_minor: number
  currency: string
  from: Person
  group_id?: string | null
  to: Person
}

export const debtForPair = (
  suggestions: readonly PairDebt[],
  meId: string,
  otherId: string,
  currency: string,
  groupId: string | null
): PairDebt | null =>
  suggestions.find(
    (suggestion) =>
      (suggestion.group_id ?? null) === groupId &&
      suggestion.currency === currency &&
      ((suggestion.from.id === meId && suggestion.to.id === otherId) ||
        (suggestion.from.id === otherId && suggestion.to.id === meId))
  ) ?? null

export const settlingDirection = (
  debt: PairDebt | null,
  meId: string
): boolean => (debt === null ? true : debt.from.id === meId)

export type PaymentWarningsInput = {
  amountMinor: number | null
  currency: string
  date: string
  expectedMinor: number | null
  otherName: string
  owedByMe: boolean
  today: string
}

export const paymentWarnings = (input: PaymentWarningsInput): string[] => {
  const warnings: string[] = []
  if (
    input.expectedMinor !== null &&
    input.amountMinor !== null &&
    input.amountMinor > input.expectedMinor
  ) {
    const extra = formatMoney(
      input.amountMinor - input.expectedMinor,
      input.currency
    )
    warnings.push(
      input.owedByMe
        ? `That is ${extra} more than you owe ${input.otherName}`
        : `That is ${extra} more than ${input.otherName} owes`
    )
  }
  if (input.date > input.today) {
    warnings.push("This date is in the future.")
  }
  return warnings
}

export type RecordedPaymentInput = {
  balanceMinor: number | null
  currency: string
  iPaid: boolean
  otherName: string
  paymentMinor: number
}

export type RecordedPaymentLine = {
  amount: string | null
  prefix: string
  suffix: string
  text: string
}

export const recordedPaymentLine = (
  input: RecordedPaymentInput
): RecordedPaymentLine => {
  if (input.balanceMinor === null) {
    return { amount: null, prefix: "Recorded", suffix: "", text: "Recorded" }
  }
  const after = input.iPaid
    ? input.balanceMinor + input.paymentMinor
    : input.balanceMinor - input.paymentMinor
  if (after > 0) {
    const amount = formatMoney(after, input.currency)
    const prefix = `Recorded \u00b7 ${input.otherName} owes you `
    return { amount, prefix, suffix: " now", text: `${prefix}${amount} now` }
  }
  if (after < 0) {
    const amount = formatMoney(-after, input.currency)
    const prefix = `Recorded \u00b7 You owe ${input.otherName} `
    return { amount, prefix, suffix: " now", text: `${prefix}${amount} now` }
  }
  const settled = `Recorded \u00b7 You and ${input.otherName} are settled up`
  return { amount: null, prefix: settled, suffix: "", text: settled }
}

export const recordedPaymentMessage = (input: RecordedPaymentInput): string =>
  recordedPaymentLine(input).text
