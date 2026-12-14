import { evaluateAmountExpression } from "./amount-expression"
import { CURRENCY_OPTIONS } from "./currencies"
import type { PaymentBody, Person, SuggestionBody } from "./generated/model"
import { DEFAULT_CURRENCY, formatMoney, normalizeCurrency } from "./money"
import { displayName } from "./person"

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
  suggestion: SuggestionBody,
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

export const debtForPair = (
  suggestions: readonly SuggestionBody[],
  meId: string,
  otherId: string,
  currency: string,
  groupId: string | null
): SuggestionBody | null =>
  suggestions.find(
    (suggestion) =>
      (suggestion.group_id ?? null) === groupId &&
      suggestion.currency === currency &&
      ((suggestion.from.id === meId && suggestion.to.id === otherId) ||
        (suggestion.from.id === otherId && suggestion.to.id === meId))
  ) ?? null

export const settlingDirection = (
  debt: SuggestionBody | null,
  meId: string
): boolean => (debt === null ? true : debt.from.id === meId)

export const suggestionsForPerson = (
  suggestions: readonly SuggestionBody[],
  personId: string | null
): readonly SuggestionBody[] =>
  personId === null
    ? suggestions
    : suggestions.filter(
        (suggestion) =>
          suggestion.from.id === personId || suggestion.to.id === personId
      )

const knownCurrency = (code: string | null | undefined): string | null => {
  if (code === null || code === undefined || code === "") {
    return null
  }
  const normalized = normalizeCurrency(code)
  return CURRENCY_OPTIONS.some((option) => option.code === normalized)
    ? normalized
    : null
}

export const paymentCurrency = (
  groupCurrency: string | null | undefined,
  myCurrency: string | null | undefined
): string =>
  knownCurrency(groupCurrency) ?? knownCurrency(myCurrency) ?? DEFAULT_CURRENCY

export type PaymentWarningsInput = {
  amountMinor: number | null
  currency: string
  date: string
  debt: SuggestionBody | null
  iPaid: boolean
  meId: string
  otherName: string
  today: string
}

export type PaymentWarnings = {
  amount: string | null
  date: string | null
}

export const paymentWarnings = (
  input: PaymentWarningsInput
): PaymentWarnings => {
  const settles =
    input.debt !== null &&
    (input.iPaid
      ? input.debt.from.id === input.meId
      : input.debt.to.id === input.meId)
  const amount =
    settles &&
    input.debt !== null &&
    input.amountMinor !== null &&
    input.amountMinor > input.debt.amount_minor
      ? `That is ${formatMoney(
          input.amountMinor - input.debt.amount_minor,
          input.currency
        )} more than ${
          input.iPaid ? `you owe ${input.otherName}` : `${input.otherName} owes`
        }`
      : null

  return {
    amount,
    date: input.date > input.today ? "This date is in the future." : null,
  }
}

export type PaymentBalanceInput = {
  currency: string
  groupId: string | null
  meId: string
  otherId: string
  simplified: boolean
  suggestions: readonly SuggestionBody[] | null
}

export const paymentBalance = (input: PaymentBalanceInput): number | null => {
  if (input.suggestions === null) {
    return null
  }
  const inScope = input.suggestions.filter(
    (suggestion) =>
      (suggestion.group_id ?? null) === input.groupId &&
      suggestion.currency === input.currency
  )
  const rows = input.simplified
    ? inScope.filter(
        (suggestion) =>
          suggestion.from.id === input.meId || suggestion.to.id === input.meId
      )
    : inScope.filter(
        (suggestion) =>
          (suggestion.from.id === input.meId &&
            suggestion.to.id === input.otherId) ||
          (suggestion.from.id === input.otherId &&
            suggestion.to.id === input.meId)
      )

  return rows.reduce(
    (total, suggestion) =>
      total + (pairBalanceMinor(suggestion, input.meId) ?? 0),
    0
  )
}

export type RecordedPaymentScope =
  | { groupName: string | null; kind: "pair" }
  | { groupName: string; kind: "group" }

export type RecordedPaymentInput = {
  balance: number | null
  currency: string
  iPaid: boolean
  otherName: string
  paymentMinor: number
  scope: RecordedPaymentScope
}

export type RecordedPayment = {
  amount: string | null
  prefix: string
  suffix: string
}

export const recordedPayment = (
  input: RecordedPaymentInput
): RecordedPayment => {
  if (input.balance === null) {
    return { amount: null, prefix: "Recorded", suffix: "" }
  }
  const after = input.iPaid
    ? input.balance + input.paymentMinor
    : input.balance - input.paymentMinor
  const where =
    input.scope.groupName === null ? "" : ` in ${input.scope.groupName}`

  if (after === 0) {
    const settled =
      input.scope.kind === "group"
        ? `Recorded \u00b7 You are settled up${where}`
        : `Recorded \u00b7 You and ${input.otherName} are settled up${where}`
    return { amount: null, prefix: settled, suffix: "" }
  }

  const amount = formatMoney(Math.abs(after), input.currency)
  if (input.scope.kind === "group") {
    return {
      amount,
      prefix:
        after > 0
          ? "Recorded \u00b7 You are owed "
          : "Recorded \u00b7 You owe ",
      suffix: `${where} now`,
    }
  }
  return {
    amount,
    prefix:
      after > 0
        ? `Recorded \u00b7 ${input.otherName} owes you `
        : `Recorded \u00b7 You owe ${input.otherName} `,
    suffix: `${where} now`,
  }
}

export const draftKey = (draft: PaymentDraft, groupId: string | null): string =>
  JSON.stringify([
    draft.amount,
    draft.currency,
    draft.date,
    draft.fromId,
    draft.notes,
    draft.toId,
    groupId,
  ])

export const isDraftDirty = (
  snapshot: string | null,
  draft: PaymentDraft,
  groupId: string | null
): boolean => snapshot !== null && snapshot !== draftKey(draft, groupId)

export const swappedSides = (
  draft: PaymentDraft
): { fromId: string; toId: string } => ({
  fromId: draft.toId,
  toId: draft.fromId,
})

export type PickedPersonInput = {
  draft: PaymentDraft
  directionPicked: boolean
  groupId: string | null
  meId: string
  personId: string
  suggestions: readonly SuggestionBody[]
}

export const pickedPerson = (
  input: PickedPersonInput
): { fromId: string; toId: string } => {
  if (input.directionPicked || input.meId === "") {
    return input.draft.fromId === input.meId
      ? { fromId: input.meId, toId: input.personId }
      : { fromId: input.personId, toId: input.draft.toId }
  }
  const debt = debtForPair(
    input.suggestions,
    input.meId,
    input.personId,
    input.draft.currency,
    input.groupId
  )
  return settlingDirection(debt, input.meId)
    ? { fromId: input.meId, toId: input.personId }
    : { fromId: input.personId, toId: input.meId }
}

export type PaymentFormInput = {
  draft: PaymentDraft
  editing: boolean
  groupId: string | null
  manual: boolean
  meId: string
  people: readonly Person[]
  selected: SuggestionBody | null
  suggestions: readonly SuggestionBody[]
  today: string
}

export type PaymentForm = {
  editingForeign: boolean
  formVisible: boolean
  iPaid: boolean
  meInvolved: boolean
  otherId: string
  otherName: string | null
  otherPerson: Person | null
  balance: SuggestionBody | null
  balanceLine: SuggestionLine | null
  warnings: PaymentWarnings
}

export const paymentForm = (input: PaymentFormInput): PaymentForm => {
  const { draft, meId } = input
  const amount = evaluateAmountExpression(draft.amount, draft.currency)
  const foreign =
    draft.fromId !== "" &&
    draft.toId !== "" &&
    draft.fromId !== meId &&
    draft.toId !== meId
  const meInvolved =
    !foreign && meId !== "" && (draft.fromId === meId || draft.toId === meId)
  const iPaid = meInvolved ? draft.fromId === meId : true
  const otherId = meInvolved ? (iPaid ? draft.toId : draft.fromId) : ""
  const otherPerson =
    input.people.find((person) => person.id === otherId) ??
    (input.selected?.from.id === otherId
      ? input.selected.from
      : input.selected?.to.id === otherId
        ? input.selected.to
        : undefined) ??
    input.suggestions
      .filter((suggestion) => suggestion.currency === draft.currency)
      .flatMap((suggestion) => [suggestion.from, suggestion.to])
      .find((person) => person.id === otherId) ??
    null
  const otherName = otherPerson ? displayName(otherPerson, meId) : null
  const balance =
    otherId !== "" && !input.editing
      ? debtForPair(
          input.suggestions,
          meId,
          otherId,
          draft.currency,
          input.groupId
        )
      : null

  return {
    balance,
    balanceLine: balance ? suggestionLine(balance, meId) : null,
    editingForeign: input.editing && foreign,
    formVisible: input.editing || input.manual || input.selected !== null,
    iPaid,
    meInvolved,
    otherId,
    otherName,
    otherPerson,
    warnings: paymentWarnings({
      amountMinor: amount.ok ? amount.amountMinor : null,
      currency: draft.currency,
      date: draft.date,
      debt: balance,
      iPaid,
      meId,
      otherName: otherName ?? "",
      today: input.today,
    }),
  }
}

export type RecordedForPaymentInput = {
  currency: string
  group: { name: string; simplified: boolean } | null
  groupId: string | null
  iPaid: boolean
  meId: string
  otherId: string
  otherName: string
  paymentMinor: number
  personal: boolean
  suggestions: readonly SuggestionBody[] | null
}

export const recordedForPayment = (
  input: RecordedForPaymentInput
): RecordedPayment => {
  const simplified = input.group?.simplified === true
  const scope: RecordedPaymentScope =
    input.group === null
      ? { groupName: null, kind: "pair" }
      : simplified
        ? { groupName: input.group.name, kind: "group" }
        : { groupName: input.group.name, kind: "pair" }

  return recordedPayment({
    balance:
      input.personal &&
      input.otherId !== "" &&
      input.suggestions !== null &&
      (input.groupId === null || input.group !== null)
        ? paymentBalance({
            currency: input.currency,
            groupId: input.groupId,
            meId: input.meId,
            otherId: input.otherId,
            simplified,
            suggestions: input.suggestions,
          })
        : null,
    currency: input.currency,
    iPaid: input.iPaid,
    otherName: input.otherName,
    paymentMinor: input.paymentMinor,
    scope,
  })
}
