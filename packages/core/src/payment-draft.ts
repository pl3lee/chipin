import { evaluateAmountExpression } from "./amount-expression"
import { CURRENCY_OPTIONS } from "./currencies"
import type {
  Expense,
  PaymentBody,
  Person,
  SuggestionBody,
} from "./generated/model"
import {
  DEFAULT_CURRENCY,
  formatMoney,
  fromMinor,
  normalizeCurrency,
} from "./money"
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
  friends: readonly Person[] | null | undefined
  groupId: string | null
  groupMembers: readonly Person[] | null | undefined
  me: Person | null
  participantsFailed?: boolean
  payment?: {
    payers?: readonly { person: Person }[] | null
    shares?: readonly { person: Person }[] | null
  } | null
}

export const paymentPartiesError = (groupId: string | null): string =>
  groupId === null
    ? "ChipIn couldn't load your friends."
    : "ChipIn couldn't load this group's members."

export const paymentAccountError = "ChipIn couldn't load your account."

export const paymentPeople = (input: PaymentPeopleInput): Person[] => {
  const byId = new Map<string, Person>()
  if (input.me) {
    byId.set(input.me.id, input.me)
  }
  const listed = input.participantsFailed
    ? []
    : input.groupId === null
      ? (input.friends ?? [])
      : (input.groupMembers ?? [])
  for (const person of listed) {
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
  group: { name: string; simplified: boolean } | null
  groupId: string | null
  iPaid: boolean
  meId: string
  otherName: string
  today: string
}

export type PaymentWarnings = {
  amount: string | null
  date: string | null
  reverse: string | null
}

// A payment the other way round does not settle anything; it grows the balance.
// A simplified group has no pair edge to name, so it names my side of the group.
const reverseWarning = (input: PaymentWarningsInput): string => {
  const pair = input.iPaid
    ? `This payment increases what ${input.otherName} owes you.`
    : `This payment increases what you owe ${input.otherName}.`

  if (input.groupId !== null && input.group === null) {
    return "This payment increases the balance in this group."
  }
  if (input.group === null || !input.group.simplified) {
    return pair
  }
  return input.iPaid
    ? `This payment increases what you are owed in ${input.group.name}.`
    : `This payment increases what you owe in ${input.group.name}.`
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
  const reverse =
    input.debt !== null &&
    input.amountMinor !== null &&
    input.amountMinor > 0 &&
    !settles
      ? reverseWarning(input)
      : null

  return {
    amount,
    date: input.date > input.today ? "This date is in the future." : null,
    reverse,
  }
}

export type PaymentBalanceInput = {
  currency: string
  groupId: string | null
  meId: string
  otherId: string
  simplified: boolean
  /** Every row of the group and currency, never filtered to one person: the
   * simplified group's net is built from all of mine. Null when unknown. */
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

const paymentAfter = ({
  balance,
  iPaid,
  paymentMinor,
}: RecordedPaymentInput): number | null =>
  balance === null ? null : balance + (iPaid ? paymentMinor : -paymentMinor)

export const recordedPayment = (
  input: RecordedPaymentInput
): RecordedPayment => {
  const after = paymentAfter(input)
  if (after === null) {
    return { amount: null, prefix: "Recorded", suffix: "" }
  }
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
    groupId,
    Object.entries(draft).sort(([left], [right]) => left.localeCompare(right)),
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

export type PaymentDraftState = { draft: PaymentDraft; groupId: string | null }

export type DraftCommit = PaymentDraftState & { baseline: string }

const commit = (draft: PaymentDraft, groupId: string | null): DraftCommit => ({
  baseline: draftKey(draft, groupId),
  draft,
  groupId,
})

export type BlankDraftInput = {
  currency?: string
  groupId: string | null
  today: string
}

export const blankDraft = (input: BlankDraftInput): DraftCommit =>
  commit(
    {
      amount: "",
      currency: input.currency ?? DEFAULT_CURRENCY,
      date: input.today,
      fromId: "",
      notes: "",
      toId: "",
    },
    input.groupId
  )

// Which side is mine, when one is. The other side may still be empty: clearing
// the person must not forget the direction the payment was recorded in.
const personalPair = (
  parties: { fromId: string; toId: string },
  meId: string
): { fromId: string; toId: string } | null => {
  if (meId === "") {
    return null
  }
  if (parties.fromId === meId && parties.toId !== meId) {
    return { fromId: meId, toId: parties.toId }
  }
  if (parties.toId === meId && parties.fromId !== meId) {
    return { fromId: parties.fromId, toId: meId }
  }
  return null
}

export type PickedPersonInput = {
  directionPicked: boolean
  draft: PaymentDraft
  editing?: boolean
  groupId: string | null
  meId: string
  personId: string
  suggestions: readonly SuggestionBody[]
}

export const pickedPerson = (
  input: PickedPersonInput
): { fromId: string; toId: string } => {
  const { draft, meId, personId } = input
  if (meId === "") {
    return draft.fromId === ""
      ? { fromId: "", toId: personId }
      : { fromId: draft.fromId, toId: personId }
  }
  const pair = personalPair(draft, meId)
  // Correcting a recorded payment replaces only its other endpoint, so the
  // direction it was recorded in survives unless the user flips it.
  if (input.editing === true && pair !== null) {
    return pair.fromId === meId
      ? { fromId: meId, toId: personId }
      : { fromId: personId, toId: meId }
  }
  if (input.directionPicked) {
    return draft.toId === meId
      ? { fromId: personId, toId: meId }
      : { fromId: meId, toId: personId }
  }
  const debt = debtForPair(
    input.suggestions,
    meId,
    personId,
    draft.currency,
    input.groupId
  )
  return settlingDirection(debt, meId)
    ? { fromId: meId, toId: personId }
    : { fromId: personId, toId: meId }
}

export type SuggestionDraftInput = {
  fallbackGroupId: string | null
  suggestion: SuggestionBody
  today: string
}

export const suggestionDraft = (input: SuggestionDraftInput): DraftCommit =>
  commit(
    {
      amount: fromMinor(
        input.suggestion.amount_minor,
        input.suggestion.currency
      ),
      currency: input.suggestion.currency,
      date: input.today,
      fromId: input.suggestion.from.id,
      notes: "",
      toId: input.suggestion.to.id,
    },
    input.suggestion.group_id ?? input.fallbackGroupId
  )

export type ManualDraftInput = {
  groupCurrency?: string | null
  groupId: string | null
  meId: string
  myCurrency?: string | null
  personId: string | null
  suggestions: readonly SuggestionBody[]
  today: string
}

export const manualDraft = (input: ManualDraftInput): DraftCommit => {
  const blank = blankDraft({
    currency: paymentCurrency(input.groupCurrency, input.myCurrency),
    groupId: input.groupId,
    today: input.today,
  })
  if (input.personId === null || input.personId === "" || input.meId === "") {
    return commit({ ...blank.draft, fromId: input.meId }, input.groupId)
  }
  const sides = pickedPerson({
    directionPicked: false,
    draft: blank.draft,
    groupId: input.groupId,
    meId: input.meId,
    personId: input.personId,
    suggestions: input.suggestions,
  })
  return commit({ ...blank.draft, ...sides }, input.groupId)
}

export type EditedPayment = {
  currency: string
  date: string
  group_id: string | null
  notes: string
  payers: readonly { person: Person }[] | null
  shares: readonly { person: Person }[] | null
  total_minor: number
}

export type PaymentParties = { fromId: string; toId: string }

// The parties a recorded payment was saved with, which is what decides whether
// its edit is a third-party one. They stay put while the draft changes.
export const paymentParties = (payment: {
  payers?: readonly { person: Person }[] | null
  shares?: readonly { person: Person }[] | null
}): PaymentParties => ({
  fromId: payment.payers?.[0]?.person.id ?? "",
  toId: payment.shares?.[0]?.person.id ?? "",
})

export const editDraft = (
  payment: EditedPayment,
  fallbackGroupId: string | null
): DraftCommit =>
  commit(
    {
      amount: fromMinor(payment.total_minor, payment.currency),
      currency: payment.currency,
      date: payment.date,
      ...paymentParties(payment),
      notes: payment.notes,
    },
    payment.group_id ?? fallbackGroupId
  )

// What "Someone else paid" has to give back: my two parties and whether I had
// flipped them. Nothing else of the draft is set aside or restored.
export type PersonalDraft = {
  directionPicked: boolean
  fromId: string
  toId: string
}

export type ThirdPartyToggleInput = {
  directionPicked: boolean
  draft: PaymentDraft
  groupId: string | null
  meId: string
  personId: string | null
  personal: PersonalDraft | null
  suggestions: readonly SuggestionBody[]
  thirdParty: boolean
}

export type ThirdPartyStep = {
  directionPicked: boolean
  fromId: string
  personal: PersonalDraft | null
  thirdParty: boolean
  toId: string
}

// "Someone else paid" keeps my parties and direction aside and gives them back
// when the user returns. Without them it falls back to the person the screen
// was opened for, or to an empty counterparty so the picker can ask for one.
export const thirdPartyToggle = (
  input: ThirdPartyToggleInput
): ThirdPartyStep => {
  if (!input.thirdParty) {
    return {
      directionPicked: input.directionPicked,
      fromId: input.draft.fromId,
      personal: {
        directionPicked: input.directionPicked,
        fromId: input.draft.fromId,
        toId: input.draft.toId,
      },
      thirdParty: true,
      toId: input.draft.toId,
    }
  }

  const restored =
    input.personal === null ? null : personalPair(input.personal, input.meId)
  if (input.personal !== null && restored !== null) {
    return {
      directionPicked: input.personal.directionPicked,
      fromId: restored.fromId,
      personal: null,
      thirdParty: false,
      toId: restored.toId,
    }
  }

  const scoped = input.personId ?? ""
  if (scoped === "" || input.meId === "") {
    return {
      directionPicked: false,
      fromId: input.meId,
      personal: null,
      thirdParty: false,
      toId: "",
    }
  }
  const sides = pickedPerson({
    directionPicked: false,
    draft: { ...input.draft, fromId: "", toId: "" },
    groupId: input.groupId,
    meId: input.meId,
    personId: scoped,
    suggestions: input.suggestions,
  })
  return {
    directionPicked: false,
    fromId: sides.fromId,
    personal: null,
    thirdParty: false,
    toId: sides.toId,
  }
}

export type PaymentFormInput = {
  draft: PaymentDraft
  /** True while correcting a recorded payment: no balance line, because the
   * rows already count it, and no amount warning either. */
  editing: boolean
  group: { name: string; simplified: boolean } | null
  groupId: string | null
  manual: boolean
  meId: string
  people: readonly Person[]
  personId: string | null
  /** The parties the payment was recorded with; null for a new payment. The
   * edit's mode comes from them, so changing an endpoint cannot swap a
   * third-party edit for a personal one halfway. */
  recorded: PaymentParties | null
  selected: SuggestionBody | null
  suggestions: readonly SuggestionBody[]
  thirdParty: boolean
  today: string
}

export type PaymentForm = {
  balance: SuggestionBody | null
  balanceLine: SuggestionLine | null
  canUseBalance: boolean
  formVisible: boolean
  iPaid: boolean
  meInvolved: boolean
  otherId: string
  otherName: string | null
  otherPerson: Person | null
  personPickerVisible: boolean
  thirdPartyMode: boolean
  warnings: PaymentWarnings
}

export const paymentForm = (input: PaymentFormInput): PaymentForm => {
  const { draft, meId } = input
  const amount = evaluateAmountExpression(draft.amount, draft.currency)
  const meInvolved =
    meId !== "" && (draft.fromId === meId || draft.toId === meId)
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
  const settles =
    balance !== null &&
    (iPaid ? balance.from.id === meId : balance.to.id === meId)
  // The mode of an edit is the one it was saved in: clearing a picker or
  // choosing myself must not hand it to the personal switch halfway.
  const recordedThirdParty =
    input.recorded !== null &&
    meId !== "" &&
    input.recorded.fromId !== meId &&
    input.recorded.toId !== meId
  const thirdPartyMode = input.thirdParty || recordedThirdParty

  return {
    balance,
    balanceLine: balance ? suggestionLine(balance, meId) : null,
    // The shortcut only fills a payment that settles the balance; the other
    // direction stays recordable, it just warns instead.
    canUseBalance: settles,
    formVisible: input.editing || input.manual || input.selected !== null,
    iPaid,
    meInvolved,
    otherId,
    otherName,
    otherPerson,
    // Ask for a counterparty whenever the personal draft has none, even on a
    // screen that was opened for a person.
    personPickerVisible:
      !thirdPartyMode &&
      (input.editing || input.manual) &&
      input.selected === null &&
      (input.editing ||
        input.personId === null ||
        input.personId === "" ||
        otherId === ""),
    thirdPartyMode,
    warnings: paymentWarnings({
      amountMinor: amount.ok ? amount.amountMinor : null,
      currency: draft.currency,
      date: draft.date,
      debt: balance,
      group: input.group,
      groupId: input.groupId,
      iPaid,
      meId,
      otherName: otherName ?? "",
      today: input.today,
    }),
  }
}

type SavedPayment = Pick<
  Expense,
  "currency" | "payers" | "shares" | "total_minor"
>

const recordedThirdPartyPayment = (
  payment: SavedPayment | null | undefined
): RecordedPayment | null => {
  if (
    !payment ||
    payment.payers?.length !== 1 ||
    payment.shares?.length !== 1 ||
    !Number.isSafeInteger(payment.total_minor) ||
    payment.total_minor <= 0 ||
    !payment.currency.trim()
  ) {
    return null
  }

  const payer = payment.payers[0]?.person
  const recipient = payment.shares[0]?.person
  const payerName = payer?.name.trim()
  const recipientName = recipient?.name.trim()
  if (!payerName || !recipientName || payer?.id === recipient?.id) {
    return null
  }

  return {
    amount: formatMoney(payment.total_minor, payment.currency),
    prefix: `Recorded · ${payerName} paid ${recipientName} `,
    suffix: "",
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
  /** False for a third-party payment, which has no balance of mine to project. */
  personal: boolean
  savedPayment?: SavedPayment | null
  /** Every row of the group and currency, never filtered to one person, so a
   * simplified group projects my net; null only when the lookup failed. */
  suggestions: readonly SuggestionBody[] | null
}

const personalProjectionInput = (
  input: RecordedForPaymentInput
): RecordedPaymentInput => {
  const simplified = input.group?.simplified === true
  const scope: RecordedPaymentScope =
    input.group === null
      ? { groupName: null, kind: "pair" }
      : simplified
        ? { groupName: input.group.name, kind: "group" }
        : { groupName: input.group.name, kind: "pair" }

  return {
    balance:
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
  }
}

export const recordedForPayment = (
  input: RecordedForPaymentInput
): RecordedPayment => {
  if (!input.personal) {
    return (
      recordedThirdPartyPayment(input.savedPayment) ?? {
        amount: null,
        prefix: "Recorded",
        suffix: "",
      }
    )
  }
  return recordedPayment(personalProjectionInput(input))
}

export const paymentProjection = (
  input: RecordedForPaymentInput
): RecordedPayment | null => {
  if (!input.personal || !input.meId || !input.otherName) {
    return null
  }

  const projection = personalProjectionInput(input)
  const after = paymentAfter(projection)
  if (after === null) {
    return null
  }

  const { scope } = projection
  const where = scope.groupName === null ? "" : ` in ${scope.groupName}`
  const group = scope.kind === "group"
  if (after === 0) {
    const subject = group ? "you" : `you and ${input.otherName}`
    return {
      amount: null,
      prefix: `After recording, ${subject} will be settled up in ${input.currency}${where}.`,
      suffix: "",
    }
  }

  const direction =
    after > 0
      ? group
        ? "you will be owed"
        : `${input.otherName} will owe you`
      : group
        ? "you will owe"
        : `you will owe ${input.otherName}`

  return {
    amount: formatMoney(Math.abs(after), input.currency),
    prefix: `After recording, ${direction} `,
    suffix: ` ${input.currency}${where}.`,
  }
}
