import { evaluateAmountExpression } from "./amount-expression"
import { todayISO } from "./date"
import type { Expense, Input, ItemInput } from "./generated/model"
import { formatMoney, fromMinor, toMinor } from "./money"

export const SPLIT_METHODS = [
  "equal",
  "exact",
  "percent",
  "shares",
  "adjustment",
  "itemized",
] as const

export type SplitMethod = (typeof SPLIT_METHODS)[number]

export const SPLIT_METHOD_CONTROL_LABELS: Record<SplitMethod, string> = {
  adjustment: "Adjust",
  equal: "Equally",
  exact: "Exact",
  itemized: "Itemize",
  percent: "Percent",
  shares: "Shares",
}

export const SPLIT_METHOD_SENTENCE: Record<SplitMethod, string> = {
  adjustment: "by adjustment",
  equal: "equally",
  exact: "by exact amounts",
  itemized: "by item",
  percent: "by percent",
  shares: "by shares",
}

export const RECURRING_EDITOR_TITLE = "Edit recurring"
export const SAVE_AND_ADD_LABEL = "Save & add another"

export const REPEAT_OPTIONS = [
  "none",
  "weekly",
  "biweekly",
  "monthly",
  "yearly",
] as const

export type RepeatOption = (typeof REPEAT_OPTIONS)[number]

export const REPEAT_LABELS: Record<RepeatOption, string> = {
  biweekly: "Every two weeks",
  monthly: "Monthly",
  none: "Never",
  weekly: "Weekly",
  yearly: "Yearly",
}

export const isSplitMethod = (value: string): value is SplitMethod =>
  (SPLIT_METHODS as readonly string[]).includes(value)

export const isRepeatOption = (value: string): value is RepeatOption =>
  (REPEAT_OPTIONS as readonly string[]).includes(value)

export type EditorPanel = "with" | "paid" | "split"

export type EditorParticipant = {
  personId: string
  included: boolean
  value: string
}

export type EditorPayer = {
  personId: string
  amount: string
}

export type EditorItem = {
  // The line's id on the saved expense; sending it back is what keeps a claim.
  id: string | null
  key: string
  name: string
  amount: string
  personIds: string[]
}

export type ExpenseEditorMode = "create" | "edit" | "duplicate"

export type ExpenseEditorState<R = unknown> = {
  mode: ExpenseEditorMode
  expenseId: string | null
  duplicateOfId: string | null
  groupId: string | null
  description: string
  categoryId: string | null
  currency: string
  amount: string
  date: string
  notes: string
  peopleIds: string[]
  payers: EditorPayer[]
  multiplePayers: boolean
  splitMethod: SplitMethod
  participants: EditorParticipant[]
  items: EditorItem[]
  extras: string
  repeat: RepeatOption
  receipt: R | null
  receiptUrl: string | null
  removeReceipt: boolean
  activePanel: EditorPanel | null
  dirty: boolean
  submitError: FieldError | null
}

export type EditorSeed = {
  date: string
  currency: string
  groupId?: string
  personIds?: readonly string[]
  meId: string
  expenseId?: string
}

export const offsetDateISO = (days: number, now: Date = new Date()) => {
  const shifted = new Date(now)
  shifted.setDate(shifted.getDate() + days)
  return todayISO(shifted)
}

const defaultParticipant = (personId: string): EditorParticipant => ({
  included: true,
  personId,
  value: "",
})

const dedupe = (values: readonly string[]) => {
  const seen = new Set<string>()
  const out: string[] = []
  for (const value of values) {
    if (seen.has(value)) {
      continue
    }
    seen.add(value)
    out.push(value)
  }
  return out
}

export const createEditorState = <R>(
  seed: EditorSeed
): ExpenseEditorState<R> => {
  const peopleIds = dedupe([seed.meId, ...(seed.personIds ?? [])])
  const payer = peopleIds[0] ?? seed.meId

  return {
    activePanel: null,
    amount: "",
    categoryId: null,
    currency: seed.currency,
    date: seed.date,
    description: "",
    dirty: false,
    duplicateOfId: null,
    expenseId: seed.expenseId ?? null,
    extras: "",
    groupId: seed.groupId ?? null,
    items: [],
    mode: seed.expenseId ? "edit" : "create",
    multiplePayers: false,
    notes: "",
    participants: peopleIds.map(defaultParticipant),
    payers: [{ amount: "", personId: payer }],
    peopleIds,
    receipt: null,
    receiptUrl: null,
    removeReceipt: false,
    repeat: "none",
    submitError: null,
    splitMethod: "equal",
  }
}

const displayValue = (
  value: string | null | undefined,
  method: SplitMethod,
  currency: string
) => {
  const raw = (value ?? "").trim()
  if (raw === "") {
    return ""
  }

  if (method === "exact" || method === "adjustment") {
    const minor = Number(raw)
    return Number.isSafeInteger(minor) ? fromMinor(minor, currency) : ""
  }

  return raw
}

export type StateFromExpenseOptions = {
  date?: string
  mode?: "edit" | "duplicate"
}

export const stateFromExpense = <R>(
  expense: Expense,
  options: StateFromExpenseOptions = {}
): ExpenseEditorState<R> => {
  const mode = options.mode ?? "edit"
  const method = isSplitMethod(expense.split_method)
    ? expense.split_method
    : "equal"
  const currency = expense.currency
  const payers = (expense.payers ?? []).map((payer) => ({
    amount: fromMinor(payer.paid_minor, currency),
    personId: payer.person.id,
  }))
  const shares = expense.shares ?? []
  const items = (expense.items ?? []).map((item, index) => ({
    amount: fromMinor(item.amount_minor, currency),
    id: item.id,
    key: `item-${index}`,
    name: item.name,
    personIds: [...(item.person_ids ?? [])],
  }))
  const peopleIds = dedupe([
    ...payers.map((payer) => payer.personId),
    ...shares.map((share) => share.person.id),
    ...items.flatMap((item) => item.personIds),
  ])
  const participants = shares.map((share) => ({
    included: true,
    personId: share.person.id,
    value: displayValue(share.value, method, currency),
  }))
  const known = new Set(participants.map((participant) => participant.personId))
  for (const personId of peopleIds) {
    if (!known.has(personId)) {
      participants.push({ ...defaultParticipant(personId), included: false })
    }
  }

  return {
    activePanel:
      options.mode === "edit" && method === "itemized" ? "split" : null,
    amount:
      expense.total_minor > 0 ? fromMinor(expense.total_minor, currency) : "",
    categoryId: expense.category || null,
    currency,
    date: mode === "duplicate" ? (options.date ?? expense.date) : expense.date,
    description: expense.description,
    dirty: false,
    duplicateOfId: mode === "duplicate" ? expense.id : null,
    expenseId: mode === "edit" ? expense.id : null,
    extras:
      expense.extras_minor > 0 ? fromMinor(expense.extras_minor, currency) : "",
    groupId: expense.group_id ?? null,
    items,
    mode,
    multiplePayers: payers.length > 1,
    notes: expense.notes,
    participants,
    payers:
      payers.length > 0
        ? payers
        : [{ amount: "", personId: peopleIds[0] ?? "" }],
    peopleIds,
    receipt: null,
    receiptUrl: mode === "edit" ? (expense.receipt_url ?? null) : null,
    removeReceipt: false,
    repeat: isRepeatOption(expense.repeat) ? expense.repeat : "none",
    submitError: null,
    splitMethod: method,
  }
}

export type InitialStateSeed = {
  date: string
  defaultCurrency: string
  duplicateOfId?: string
  expense: Expense | null
  expenseId?: string
  groupId?: string
  groups: readonly {
    currency: string
    id: string
    members: readonly {
      id: string
      isDeleted: boolean
      weight: number | null
    }[]
  }[]
  meId: string
  personIds?: readonly string[]
}

export const initialState = <R>(
  seed: InitialStateSeed
): ExpenseEditorState<R> | null => {
  if (seed.expenseId || seed.duplicateOfId) {
    if (!seed.expense) {
      return null
    }
    return stateFromExpense<R>(seed.expense, {
      date: seed.date,
      mode: seed.duplicateOfId ? "duplicate" : "edit",
    })
  }

  const group = seed.groups.find((candidate) => candidate.id === seed.groupId)
  const members = liveMembers(group?.members ?? [])
  const created = createEditorState<R>({
    currency: group?.currency ?? seed.defaultCurrency,
    date: seed.date,
    groupId: seed.groupId,
    meId: seed.meId,
    personIds: group
      ? members.map((member) => member.id)
      : (seed.personIds ?? []),
  })
  if (!group) {
    return created
  }

  const defaults = groupDefaultSplit(members)
  return {
    ...expenseEditorReducer(created, {
      type: "setSplitMethod",
      method: defaults.method,
      weights: defaults.weights,
    }),
    dirty: false,
  }
}

export type GroupMemberRef = {
  id: string
  weight: number | null
}

export type ExpenseEditorAction<R> =
  | { type: "reset"; seed: EditorSeed }
  | { type: "load"; state: ExpenseEditorState<R> }
  | {
      type: "setGroup"
      groupId: string | null
      members: readonly GroupMemberRef[]
      currency?: string
    }
  | { type: "removeGroup"; personIds: readonly string[] }
  | { type: "setDescription"; value: string }
  | { type: "setCategory"; categoryId: string | null }
  | { type: "setCurrency"; currency: string }
  | { type: "setAmount"; value: string }
  | { type: "setDate"; value: string }
  | { type: "setNotes"; value: string }
  | { type: "setRepeat"; repeat: RepeatOption }
  | { type: "setPeople"; personIds: readonly string[] }
  | { type: "removePerson"; personId: string }
  | { type: "setPanel"; panel: EditorPanel | null }
  | { type: "setMultiplePayers"; multiple: boolean }
  | { type: "setPayer"; personId: string }
  | { type: "setPayerAmount"; personId: string; amount: string }
  | {
      type: "setSplitMethod"
      method: SplitMethod
      weights?: Readonly<Record<string, string | null>>
    }
  | { type: "toggleParticipant"; personId: string }
  | { type: "setParticipantValue"; personId: string; value: string }
  | { type: "addItem" }
  | { type: "setItem"; key: string; patch: Partial<Omit<EditorItem, "key">> }
  | { type: "toggleItemPerson"; key: string; personId: string }
  | { type: "removeItem"; key: string }
  | { type: "setExtras"; value: string }
  | { type: "setReceipt"; receipt: R | null }
  | { type: "removeReceipt" }
  | { type: "setSubmitError"; error: FieldError | null }

const markDirty = <R>(state: ExpenseEditorState<R>): ExpenseEditorState<R> => ({
  ...state,
  dirty: true,
})

const reconcile = <R>(
  state: ExpenseEditorState<R>,
  personIds: readonly string[]
): ExpenseEditorState<R> => {
  const peopleIds = dedupe(personIds)
  const included = new Set(peopleIds)
  const existing = new Map(
    state.participants.map((participant) => [participant.personId, participant])
  )
  const participants = peopleIds.map(
    (personId) => existing.get(personId) ?? defaultParticipant(personId)
  )
  const payerMap = new Map(
    state.payers.map((payer) => [payer.personId, payer] as const)
  )
  const payers = peopleIds.map(
    (personId) => payerMap.get(personId) ?? { amount: "", personId }
  )
  const keepPayer = payers.find(
    (payer) => payer.personId === state.payers[0]?.personId
  )
  const items = state.items.map((item) => ({
    ...item,
    personIds: item.personIds.filter((personId) => included.has(personId)),
  }))

  const next: ExpenseEditorState<R> = {
    ...state,
    items,
    participants,
    payers: state.multiplePayers
      ? payers
      : [
          keepPayer ??
            payers[0] ?? { amount: "", personId: peopleIds[0] ?? "" },
        ],
    peopleIds,
  }

  return next
}

export const splitValuePlaceholder = (method: SplitMethod) => {
  switch (method) {
    case "exact":
      return "0.00"
    case "adjustment":
      return "0.00"
    case "percent":
      return "0"
    case "shares":
      return "1"
    default:
      return ""
  }
}

const prefillValues = (
  state: ExpenseEditorState,
  method: SplitMethod,
  weights?: Readonly<Record<string, string | null>>
): EditorParticipant[] => {
  const included = state.participants.filter(
    (participant) => participant.included
  )
  if (included.length === 0) {
    return state.participants
  }

  const total = editorTotalMinor(state)
  const fill = new Map<string, string>()

  if (method === "shares") {
    const declared = included
      .map((participant) => weights?.[participant.personId]?.trim())
      .filter((value): value is string => value !== undefined && value !== "")
    const smallest = declared.reduce<number | null>((min, value) => {
      const parsed = parseDecimalScaled(value, 4)
      if (parsed === null || parsed <= 0) {
        return min
      }
      return min === null || parsed < min ? parsed : min
    }, null)
    const fallback = smallest === null ? "1" : formatPercentBasis(smallest)

    for (const participant of included) {
      if (participant.value.trim() !== "") {
        continue
      }
      const weight = weights?.[participant.personId]?.trim()
      fill.set(
        participant.personId,
        weight === undefined || weight === "" ? fallback : weight
      )
    }
  }

  if (method === "adjustment") {
    for (const participant of included) {
      if (participant.value.trim() === "") {
        fill.set(participant.personId, "0.00")
      }
    }
  }

  if (method === "exact") {
    const emptyIncluded = included.filter(
      (participant) => participant.value.trim() === ""
    )
    if (emptyIncluded.length > 0) {
      const assigned = included.reduce(
        (sum, participant) =>
          sum + (parseMinor(participant.value, state.currency) ?? 0),
        0
      )
      const remaining = Math.max((total ?? 0) - assigned, 0)
      const base = Math.floor(remaining / emptyIncluded.length)
      let leftover = remaining - base * emptyIncluded.length
      for (const participant of emptyIncluded) {
        const extra = leftover > 0 ? 1 : 0
        leftover -= extra
        fill.set(participant.personId, fromMinor(base + extra, state.currency))
      }
    }
  }

  if (method === "percent") {
    const emptyIncluded = included.filter(
      (participant) => participant.value.trim() === ""
    )
    if (emptyIncluded.length > 0) {
      const assigned = included.reduce(
        (sum, participant) =>
          sum + (parseDecimalScaled(participant.value, 4) ?? 0),
        0
      )
      const remaining = Math.max(1_000_000 - assigned, 0)
      const base = Math.floor(remaining / emptyIncluded.length)
      let leftover = remaining - base * emptyIncluded.length
      for (const participant of emptyIncluded) {
        const extra = leftover > 0 ? 1 : 0
        leftover -= extra
        fill.set(participant.personId, formatPercentBasis(base + extra))
      }
    }
  }

  if (fill.size === 0) {
    return state.participants
  }

  return state.participants.map((participant) => {
    const value = fill.get(participant.personId)
    return value === undefined ? participant : { ...participant, value }
  })
}
const reduceExpenseEditor = <R>(
  state: ExpenseEditorState<R>,
  action: ExpenseEditorAction<R>
): ExpenseEditorState<R> => {
  switch (action.type) {
    case "reset":
      return createEditorState<R>(action.seed)
    case "load":
      return action.state
    case "setGroup": {
      const { method, weights } = groupDefaultSplit(action.members)
      const next = reconcile(
        {
          ...state,
          currency: action.currency ?? state.currency,
          groupId: action.groupId,
          splitMethod: method,
        },
        action.members.map((member) => member.id)
      )
      const cleared = {
        ...next,
        participants: next.participants.map((participant) => ({
          ...participant,
          value: "",
        })),
      }
      return markDirty({
        ...cleared,
        participants: prefillValues(cleared, method, weights),
      })
    }
    case "removeGroup": {
      const next = reduceExpenseEditor(state, {
        groupId: null,
        members: action.personIds.map((id) => ({ id, weight: null })),
        type: "setGroup",
      })
      return markDirty({
        ...next,
        amount: fromMinor(itemTotalMinor(state), state.currency),
        extras: "",
        items: [],
        splitMethod: "equal",
      })
    }
    case "setDescription":
      return markDirty({ ...state, description: action.value })
    case "setCategory":
      return markDirty({ ...state, categoryId: action.categoryId })
    case "setCurrency":
      return markDirty({ ...state, currency: action.currency })
    case "setAmount":
      return markDirty({ ...state, amount: action.value })
    case "setDate":
      return markDirty({ ...state, date: action.value })
    case "setNotes":
      return markDirty({ ...state, notes: action.value })
    case "setRepeat":
      return markDirty({ ...state, repeat: action.repeat })
    case "setPeople": {
      const next = reconcile(state, action.personIds)
      return markDirty(
        state.splitMethod === "shares" || state.splitMethod === "adjustment"
          ? { ...next, participants: prefillValues(next, state.splitMethod) }
          : next
      )
    }
    case "removePerson":
      return markDirty(
        reconcile(
          state,
          state.peopleIds.filter((personId) => personId !== action.personId)
        )
      )
    case "setPanel":
      return { ...state, activePanel: action.panel }
    case "setMultiplePayers":
      if (action.multiple === state.multiplePayers) {
        return state
      }
      return markDirty({
        ...state,
        multiplePayers: action.multiple,
        payers: action.multiple
          ? state.peopleIds.map((personId) => ({
              amount:
                personId === state.payers[0]?.personId ? state.amount : "",
              personId,
            }))
          : [
              state.payers.find(
                (payer) => parsePayerMinor(state, payer.amount) > 0
              ) ?? {
                amount: "",
                personId: state.peopleIds[0] ?? "",
              },
            ],
      })
    case "setPayer":
      return markDirty({
        ...state,
        payers: [{ amount: "", personId: action.personId }],
      })
    case "setPayerAmount": {
      const exists = state.payers.some(
        (payer) => payer.personId === action.personId
      )
      return markDirty({
        ...state,
        payers: exists
          ? state.payers.map((payer) =>
              payer.personId === action.personId
                ? { ...payer, amount: action.amount }
                : payer
            )
          : [
              ...state.payers,
              { amount: action.amount, personId: action.personId },
            ],
      })
    }
    case "setSplitMethod": {
      const cleared =
        action.method === state.splitMethod
          ? state
          : {
              ...state,
              participants: state.participants.map((participant) => ({
                ...participant,
                value: "",
              })),
            }
      const next = { ...cleared, splitMethod: action.method }
      return markDirty({
        ...next,
        participants: prefillValues(next, action.method, action.weights),
      })
    }
    case "toggleParticipant": {
      const participant = state.participants.find(
        (candidate) => candidate.personId === action.personId
      )
      if (!participant) {
        return state
      }

      const included = !participant.included
      const participants = state.participants.map((candidate) =>
        candidate.personId === action.personId
          ? { ...candidate, included }
          : candidate
      )
      const items = state.items.map((item) => ({
        ...item,
        personIds: included
          ? dedupe([...item.personIds, action.personId])
          : item.personIds.filter((personId) => personId !== action.personId),
      }))
      const next: ExpenseEditorState<R> = { ...state, items, participants }
      if (
        included &&
        state.splitMethod !== "equal" &&
        state.splitMethod !== "itemized"
      ) {
        return markDirty({
          ...next,
          participants: prefillValues(next, state.splitMethod),
        })
      }
      return markDirty(next)
    }
    case "setParticipantValue":
      return markDirty({
        ...state,
        participants: state.participants.map((participant) =>
          participant.personId === action.personId
            ? { ...participant, value: action.value }
            : participant
        ),
      })
    case "addItem":
      return markDirty({
        ...state,
        items: [
          ...state.items,
          {
            amount: "",
            id: null,
            key: `item-${Date.now()}-${state.items.length}`,
            name: "",
            personIds: canCollectItemClaims(state)
              ? []
              : state.participants
                  .filter((participant) => participant.included)
                  .map((participant) => participant.personId),
          },
        ],
      })
    case "setItem":
      return markDirty({
        ...state,
        items: state.items.map((item) =>
          item.key === action.key ? { ...item, ...action.patch } : item
        ),
      })
    case "toggleItemPerson":
      return markDirty({
        ...state,
        items: state.items.map((item) =>
          item.key === action.key
            ? {
                ...item,
                personIds: item.personIds.includes(action.personId)
                  ? item.personIds.filter(
                      (personId) => personId !== action.personId
                    )
                  : [...item.personIds, action.personId],
              }
            : item
        ),
      })
    case "removeItem":
      return markDirty({
        ...state,
        items: state.items.filter((item) => item.key !== action.key),
      })
    case "setExtras":
      return markDirty({ ...state, extras: action.value })
    case "setReceipt":
      return markDirty({ ...state, receipt: action.receipt })
    case "removeReceipt":
      return markDirty(
        state.receipt
          ? { ...state, receipt: null }
          : { ...state, receiptUrl: null, removeReceipt: true }
      )
    case "setSubmitError":
      return { ...state, submitError: action.error }
    default:
      return state
  }
}

export const expenseEditorReducer = <R>(
  state: ExpenseEditorState<R>,
  action: ExpenseEditorAction<R>
): ExpenseEditorState<R> => {
  const next = reduceExpenseEditor(state, action)
  if (action.type === "setPanel" || action.type === "setSubmitError") {
    return next
  }
  return next.submitError === null ? next : { ...next, submitError: null }
}
export const parseDecimalScaled = (
  value: string,
  scale: number
): number | null => {
  const trimmed = value.trim()
  const match = /^(-?)(\d*)(?:\.(\d*))?$/.exec(trimmed)
  if (!match) {
    return null
  }
  const [, sign, whole = "", fraction = ""] = match
  if (whole === "" && fraction === "") {
    return null
  }

  const padded = fraction.padEnd(scale + 1, "0")
  const kept = padded.slice(0, scale)
  const nextDigit = Number(padded[scale] ?? "0")
  let digits = BigInt(`${whole || "0"}${kept}`)
  if (nextDigit >= 5) {
    digits += 1n
  }
  const rounded = Number(digits)
  if (!Number.isSafeInteger(rounded)) {
    return null
  }

  return sign === "-" ? -rounded : rounded
}

const parseMinor = (value: string, currency: string): number | null => {
  const trimmed = value.trim()
  if (trimmed === "") {
    return null
  }

  try {
    return toMinor(trimmed, currency)
  } catch {
    return null
  }
}

const parsePayerMinor = (state: ExpenseEditorState, value: string) =>
  parseMinor(value, state.currency) ?? 0

export const itemTotalMinor = (state: ExpenseEditorState): number => {
  const items = state.items.reduce(
    (sum, item) => sum + (parseMinor(item.amount, state.currency) ?? 0),
    0
  )
  const extras = parseMinor(state.extras, state.currency) ?? 0
  return items + extras
}

export const editorTotalMinor = (state: ExpenseEditorState): number | null => {
  if (state.splitMethod === "itemized") {
    return itemTotalMinor(state)
  }

  const result = evaluateAmountExpression(state.amount, state.currency)
  return result.ok ? result.amountMinor : null
}

export const paidMinor = (state: ExpenseEditorState): number =>
  state.payers.reduce(
    (sum, payer) => sum + parsePayerMinor(state, payer.amount),
    0
  )

export const payerRemainingMinor = (state: ExpenseEditorState): number => {
  const total = editorTotalMinor(state)
  if (total === null) {
    return 0
  }

  return total - (state.multiplePayers ? paidMinor(state) : total)
}

export type RemainingToAssign =
  | { kind: "minor"; remainingMinor: number }
  | { kind: "percent"; remainingPercent: number }
  | { kind: "shares"; totalShares: number }
  | { kind: "settled" }

const participantValues = (state: ExpenseEditorState) =>
  state.participants.filter((participant) => participant.included)

export const remainingToAssign = (
  state: ExpenseEditorState
): RemainingToAssign => {
  const included = participantValues(state)

  switch (state.splitMethod) {
    case "equal":
    case "itemized":
      return { kind: "settled" }
    case "exact": {
      const total = editorTotalMinor(state) ?? 0
      const assigned = included.reduce(
        (sum, participant) =>
          sum + (parseMinor(participant.value, state.currency) ?? 0),
        0
      )
      return { kind: "minor", remainingMinor: total - assigned }
    }
    case "adjustment": {
      const total = editorTotalMinor(state) ?? 0
      const adjustments = included.reduce(
        (sum, participant) =>
          sum + (parseMinor(participant.value, state.currency) ?? 0),
        0
      )
      return { kind: "minor", remainingMinor: total - adjustments }
    }
    case "percent": {
      const assigned = included.reduce(
        (sum, participant) =>
          sum + (parseDecimalScaled(participant.value, 4) ?? 0),
        0
      )
      return {
        kind: "percent",
        remainingPercent: (1_000_000 - assigned) / 10_000,
      }
    }
    case "shares": {
      const totalShares = included.reduce(
        (sum, participant) =>
          sum + (parseDecimalScaled(participant.value, 4) ?? 0),
        0
      )
      return { kind: "shares", totalShares: totalShares / 10_000 }
    }
  }
}

export const formatPercentBasis = (basis: number) => {
  const whole = Math.trunc(basis / 10_000)
  const fraction = String(basis % 10_000)
    .padStart(4, "0")
    .replace(/0+$/, "")
  return fraction === "" ? String(whole) : `${whole}.${fraction}`
}
export const buildExpenseInput = (state: ExpenseEditorState): Input => {
  const total = editorTotalMinor(state) ?? 0
  const included = participantValues(state)

  const payers = state.multiplePayers
    ? state.payers
        .map((payer) => ({
          paid_minor: parsePayerMinor(state, payer.amount),
          person_id: payer.personId,
        }))
        .filter((payer) => payer.person_id !== "" && payer.paid_minor > 0)
    : [
        {
          paid_minor: total,
          person_id: state.payers[0]?.personId ?? state.peopleIds[0] ?? "",
        },
      ]

  const participants = included.map((participant) => {
    switch (state.splitMethod) {
      case "equal":
        return { person_id: participant.personId }
      case "exact":
      case "adjustment":
        return {
          person_id: participant.personId,
          value: String(parseMinor(participant.value, state.currency) ?? 0),
        }
      case "percent":
      case "shares":
        return {
          person_id: participant.personId,
          value: participant.value.trim() || "0",
        }
      default:
        return { person_id: participant.personId }
    }
  })

  const items: ItemInput[] = namedItems(state).map((item) => ({
    amount_minor: parseMinor(item.amount, state.currency) ?? 0,
    id: item.id ?? undefined,
    name: item.name.trim() || "Item",
    person_ids:
      state.mode === "create" && canCollectItemClaims(state)
        ? []
        : item.personIds,
  }))

  return {
    category: state.categoryId ?? undefined,
    currency: state.currency,
    date: state.date,
    description: state.description.trim(),
    group_id: state.groupId ?? undefined,
    notes: state.notes.trim(),
    payers,
    repeat: state.repeat,
    split: {
      extras_minor:
        state.splitMethod === "itemized"
          ? (parseMinor(state.extras, state.currency) ?? 0)
          : undefined,
      items: state.splitMethod === "itemized" ? items : undefined,
      method: state.splitMethod,
      participants: state.splitMethod === "itemized" ? undefined : participants,
    },
    total_minor: total,
  }
}

export const nextExpenseState = <R>(
  state: ExpenseEditorState<R>,
  options: {
    meId: string
    date: string
    members?: readonly GroupMemberRef[]
  }
): ExpenseEditorState<R> => {
  const base = createEditorState<R>({
    currency: state.currency,
    date: options.date,
    groupId: state.groupId ?? undefined,
    meId: options.meId,
    personIds: state.peopleIds,
  })
  const carried = expenseEditorReducer(base, {
    type: "setSplitMethod",
    method: state.splitMethod,
    weights: options.members
      ? groupDefaultSplit(options.members).weights
      : undefined,
  })
  return {
    ...carried,
    activePanel: null,
    dirty: false,
    duplicateOfId: null,
    expenseId: null,
    mode: "create",
  }
}

// liveMembers are the people a new expense can name. A deleted person stays a
// group member so their old records keep their balances, but nobody adds them to
// a new expense, so they are left out of the defaults and the picker.
export const liveMembers = <T extends { isDeleted: boolean }>(
  members: readonly T[]
): T[] => members.filter((member) => !member.isDeleted)

/** Groups the expense picker suggests: active groups other than the selected one. */
export const groupSuggestions = <
  T extends { archivedAt: string | null; id: string },
>(
  groups: readonly T[],
  selectedGroupId: string | null
): T[] =>
  groups.filter(
    (group) => group.archivedAt === null && group.id !== selectedGroupId
  )

export const groupDefaultSplit = (
  members: readonly GroupMemberRef[]
): { method: SplitMethod; weights: Record<string, string | null> } => {
  const weights: Record<string, string | null> = {}
  let hasWeight = false
  for (const member of members) {
    const weight =
      member.weight === null || member.weight <= 0
        ? null
        : String(member.weight)
    weights[member.id] = weight
    if (weight !== null) {
      hasWeight = true
    }
  }

  return { method: hasWeight ? "shares" : "equal", weights }
}

const namedItems = (state: ExpenseEditorState) =>
  state.items.filter(
    (item) => item.name.trim() !== "" || item.amount.trim() !== ""
  )

export type UnclaimedLinesError = {
  /** The control that owns the rule the line breaks. */
  field: Extract<EditorField, "repeat" | "split">
  message: string
}

/**
 * The local refusals an itemized draft can make on its own. An open line in a
 * direct expense is the split; the same line in a repeating expense is the
 * repeat choice, which forbids claims waiting.
 */
export const unclaimedLinesError = (
  state: ExpenseEditorState
): UnclaimedLinesError | null => {
  if (state.splitMethod !== "itemized") {
    return null
  }

  const open = namedItems(state).filter((item) => item.personIds.length === 0)
  if (open.length === 0) {
    return null
  }
  if (state.groupId === null) {
    return {
      field: "split",
      message: `item "${open[0]?.name.trim() || "Item"}" has no people`,
    }
  }
  if (state.repeat !== "none") {
    return {
      field: "repeat",
      message: "a repeating expense cannot have unclaimed lines",
    }
  }

  return null
}

export const canCollectItemClaims = (state: ExpenseEditorState): boolean =>
  state.groupId !== null &&
  state.splitMethod === "itemized" &&
  state.repeat === "none"

export const hasUnclaimedLines = (state: ExpenseEditorState): boolean =>
  state.splitMethod === "itemized" &&
  namedItems(state).some((item) => item.personIds.length === 0)

export const groupRemovalWarning = (
  state: ExpenseEditorState
): string | null => {
  if (state.groupId === null || state.splitMethod !== "itemized") {
    return null
  }
  const itemCount = namedItems(state).length
  const hasTax = (parseMinor(state.extras, state.currency) ?? 0) > 0
  if (itemCount === 0 && !hasTax) {
    return null
  }
  const title = state.description.trim() || "This expense"
  const items =
    itemCount === 0
      ? null
      : `${itemCount} ${itemCount === 1 ? "item" : "items"}`
  const lost = items !== null ? "the items are" : "the tax is"
  const held = items !== null ? `${items}${hasTax ? " and tax" : ""}` : "tax"
  return `${title} has ${held}. Without a group ${lost} removed and it is split equally.`
}

export const payerIds = (state: ExpenseEditorState): string[] => {
  if (!state.multiplePayers) {
    return state.payers.slice(0, 1).map((payer) => payer.personId)
  }

  return state.payers
    .filter((payer) => parsePayerMinor(state, payer.amount) > 0)
    .map((payer) => payer.personId)
}

export type EditorField =
  | "amount"
  | "category"
  | "date"
  | "description"
  | "general"
  | "payer"
  | "repeat"
  | "split"
  | "with"

export type FieldError = {
  field: EditorField
  message: string
}

const descriptionError = (state: ExpenseEditorState): FieldError | null =>
  state.description.trim() === ""
    ? { field: "description", message: "Add a description." }
    : null

const peopleError = (state: ExpenseEditorState): FieldError | null =>
  state.peopleIds.length === 0
    ? { field: "with", message: "Add at least one person." }
    : null

const amountError = (
  state: ExpenseEditorState,
  total: number | null
): FieldError | null => {
  if (total !== null) {
    return null
  }
  const result = evaluateAmountExpression(state.amount, state.currency)
  return {
    field: "amount",
    message: result.ok ? "Enter an amount." : result.error.message,
  }
}

const payerError = (
  state: ExpenseEditorState,
  total: number | null
): FieldError | null => {
  if (
    total === null ||
    !state.multiplePayers ||
    payerRemainingMinor(state) === 0
  ) {
    return null
  }
  const paid = paidMinor(state)
  const difference = total - paid
  return {
    field: "payer",
    message: `Payers paid ${formatMoney(paid, state.currency)}, ${formatMoney(Math.abs(difference), state.currency)} ${difference < 0 ? "over" : "short"} of the ${formatMoney(total, state.currency)} total.`,
  }
}

const itemizedEmptyError = (state: ExpenseEditorState): FieldError | null =>
  state.splitMethod === "itemized" && state.items.length === 0
    ? { field: "split", message: "Add at least one item." }
    : null

export const splitMismatchError = (
  state: ExpenseEditorState
): FieldError | null => {
  const total = editorTotalMinor(state)
  if (total === null) {
    return null
  }
  const remaining = remainingToAssign(state)
  if (state.splitMethod === "exact" && remaining.kind === "minor") {
    if (remaining.remainingMinor === 0) {
      return null
    }
    const assigned = total - remaining.remainingMinor
    return {
      field: "split",
      message: `Amounts add up to ${formatMoney(assigned, state.currency)}, ${formatMoney(Math.abs(remaining.remainingMinor), state.currency)} ${remaining.remainingMinor < 0 ? "over" : "short"}`,
    }
  }
  if (state.splitMethod === "percent" && remaining.kind === "percent") {
    if (remaining.remainingPercent === 0) {
      return null
    }
    const assignedBasis = Math.round(
      (100 - remaining.remainingPercent) * 10_000
    )
    const differenceBasis = Math.round(
      Math.abs(remaining.remainingPercent) * 10_000
    )
    return {
      field: "split",
      message: `Percents add up to ${formatPercentBasis(assignedBasis)}%, ${formatPercentBasis(differenceBasis)}% ${remaining.remainingPercent < 0 ? "over" : "short"}`,
    }
  }
  if (state.splitMethod === "adjustment" && remaining.kind === "minor") {
    if (remaining.remainingMinor >= 0) {
      return null
    }
    const assigned = total - remaining.remainingMinor
    return {
      field: "split",
      message: `Adjustments add up to ${formatMoney(assigned, state.currency)}, ${formatMoney(-remaining.remainingMinor, state.currency)} over the total`,
    }
  }
  return null
}

export type SavedExpenseKind = "added" | "saved"

export type SavedExpenseText = {
  /** The money, rendered in the money face. */
  amount: string
  /** The sentence before the amount, ending in its separator. */
  lead: string
}

export const savedExpenseText = (
  kind: SavedExpenseKind,
  description: string,
  totalMinor: number,
  currency: string
): SavedExpenseText => ({
  amount: formatMoney(totalMinor, currency),
  lead: `${kind === "added" ? "Added" : "Saved"} ${description.trim() || "expense"} · `,
})

export const UNDO_CONFLICT_MESSAGE =
  "Couldn't undo: this expense changed after you saved it."

export const editorFieldForMessage = (message: string): EditorField => {
  const lower = message.toLowerCase()
  if (lower.includes("payer") || lower.includes("paid")) {
    return "payer"
  }
  if (
    lower.includes("split") ||
    lower.includes("exact") ||
    lower.includes("percent") ||
    lower.includes("share") ||
    lower.includes("adjust") ||
    lower.includes("item") ||
    lower.includes("owed") ||
    lower.includes("assign")
  ) {
    return "split"
  }
  if (lower.includes("description")) {
    return "description"
  }
  if (lower.includes("categor")) {
    return "category"
  }
  if (
    lower.includes("member") ||
    lower.includes("person") ||
    lower.includes("people")
  ) {
    return "with"
  }
  if (lower.includes("repeat")) {
    return "repeat"
  }
  if (lower.includes("date")) {
    return "date"
  }
  if (
    lower.includes("currency") ||
    lower.includes("amount") ||
    lower.includes("total")
  ) {
    return "amount"
  }
  return "general"
}

export type SavedExpenseNotice = {
  amountMinor: number
  currency: string
  description: string
  expenseId: string
  kind: SavedExpenseKind
}

export type EditorErrorAnchor = Exclude<EditorField, "general">

export type SavedExpenseUndo =
  | { kind: "delete" }
  | { expectedUpdatedAt: string; input: Input; kind: "restore" }

/** The PUT payload an edit of this expense sends, claims flag included. */
export const editableExpenseInput = (expense: Expense): Input => {
  const input = buildExpenseInput(stateFromExpense(expense, { mode: "edit" }))
  input.let_people_claim_items = expense.let_people_claim_items ?? false
  return input
}

export const savedExpenseUndo = (
  previous: Expense | null,
  saved: Expense
): SavedExpenseUndo => {
  if (previous === null || previous.id !== saved.id) {
    return { kind: "delete" }
  }
  const input = editableExpenseInput(previous)
  const savedItemIds = new Set((saved.items ?? []).map((item) => item.id))
  if (input.split.items) {
    input.split.items = input.split.items.map((item) =>
      item.id !== undefined && savedItemIds.has(item.id)
        ? item
        : { ...item, id: undefined }
    )
  }
  return {
    expectedUpdatedAt: saved.updated_at,
    input,
    kind: "restore",
  }
}

/** The checks the editor can make without the server; the API still validates the split. */
export const validateExpenseEditorErrors = (
  state: ExpenseEditorState
): FieldError[] => {
  const total = editorTotalMinor(state)
  return [
    descriptionError(state),
    peopleError(state),
    amountError(state, total),
    payerError(state, total),
    splitMismatchError(state),
    itemizedEmptyError(state),
    unclaimedLinesError(state),
  ].filter((error): error is FieldError => error !== null)
}

export const validateExpenseEditor = (
  state: ExpenseEditorState
): FieldError | null => validateExpenseEditorErrors(state)[0] ?? null

export const canPreview = (state: ExpenseEditorState): boolean =>
  descriptionError(state) === null &&
  peopleError(state) === null &&
  amountError(state, editorTotalMinor(state)) === null &&
  splitMismatchError(state) === null &&
  itemizedEmptyError(state) === null

export const payerNames = (
  state: ExpenseEditorState,
  meId: string,
  nameFor: (personId: string) => string
): string[] => {
  const name = (personId: string) =>
    personId === meId ? "you" : nameFor(personId)
  if (!state.multiplePayers) {
    return [name(state.payers[0]?.personId ?? "")]
  }
  return state.peopleIds
    .filter(
      (personId) =>
        (state.payers.find((payer) => payer.personId === personId)?.amount ??
          "") !== ""
    )
    .map(name)
}
