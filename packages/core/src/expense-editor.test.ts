import { describe, expect, it } from "vitest"
import {
  buildExpenseInput,
  canPreview,
  createEditorState,
  type ExpenseEditorState,
  editorFieldForMessage,
  editorTotalMinor,
  expenseEditorReducer,
  groupDefaultSplit,
  groupRemovalWarning,
  groupSuggestions,
  hasUnclaimedLines,
  initialState,
  itemTotalMinor,
  liveMembers,
  nextExpenseState,
  offsetDateISO,
  payerNames,
  payerRemainingMinor,
  remainingToAssign,
  savedExpenseText,
  savedExpenseUndo,
  splitValuePlaceholder,
  stateFromExpense,
  unclaimedLinesError,
  validateExpenseEditor,
  validateExpenseEditorErrors,
} from "./expense-editor"
import type { Expense, Person } from "./generated/model"

const person = (id: string, name: string): Person => ({
  avatar_url: "",
  email: null,
  id,
  is_deleted: false,
  is_placeholder: false,
  name,
})

const me = person("p-me", "Billy Lee")
const sam = person("p-sam", "Sam Rivera")
const alex = person("p-alex", "Alex Chen")

const expense = (overrides: Partial<Expense> = {}): Expense => ({
  category: "dining",
  comment_count: 0,
  conversion_id: null,
  created_at: "2026-11-20T10:00:00Z",
  created_by: me,
  currency: "USD",
  date: "2026-11-20",
  deleted_at: null,
  description: "Dinner at Lupa",
  extras_minor: 0,
  group_id: "g-1",
  group_name: "Lisbon trip",
  id: "e-1",
  items: [],
  kind: "expense",
  my_effect_minor: 4210,
  notes: "Great pasta",
  payers: [{ paid_minor: 8420, person: me }],
  rates_date: null,
  receipt_url: null,
  recurring_schedule_id: null,
  repeat: "monthly",
  shares: [
    { owed_minor: 4210, person: me, value: "" },
    { owed_minor: 4210, person: sam, value: "" },
  ],
  split_method: "equal",
  total_minor: 8420,
  updated_at: "2026-11-20T10:00:00Z",
  updated_by: me,
  ...overrides,
})

const stateFor = () =>
  createEditorState({
    currency: "USD",
    date: "2026-11-20",
    groupId: "g-1",
    meId: me.id,
    personIds: [sam.id],
  })

describe("createEditorState", () => {
  it("starts with me and the context person, me paying, split equally", () => {
    const state = stateFor()

    expect(state.peopleIds).toEqual([me.id, sam.id])
    expect(state.payers).toEqual([{ amount: "", personId: me.id }])
    expect(state.splitMethod).toBe("equal")
    expect(
      state.participants.map((participant) => participant.personId)
    ).toEqual([me.id, sam.id])
    expect(
      state.participants.every((participant) => participant.included)
    ).toBe(true)
  })
})

describe("stateFromExpense", () => {
  it("round-trips every field including split values", () => {
    const state = stateFromExpense(
      expense({
        extras_minor: 620,
        items: [
          { amount_minor: 2400, id: "i-1", name: "Pasta", person_ids: [me.id] },
          { amount_minor: 5400, id: "i-2", name: "Wine", person_ids: [sam.id] },
        ],
        payers: [
          { paid_minor: 4000, person: me },
          { paid_minor: 4420, person: sam },
        ],
        shares: [
          { owed_minor: 3020, person: me, value: "3020" },
          { owed_minor: 5400, person: sam, value: "5400" },
        ],
        split_method: "exact",
      }),
      { date: "2026-12-01", mode: "edit" }
    )

    expect(state.description).toBe("Dinner at Lupa")
    expect(state.categoryId).toBe("dining")
    expect(state.amount).toBe("84.20")
    expect(state.date).toBe("2026-11-20")
    expect(state.groupId).toBe("g-1")
    expect(state.notes).toBe("Great pasta")
    expect(state.repeat).toBe("monthly")
    expect(state.multiplePayers).toBe(true)
    expect(state.payers).toEqual([
      { amount: "40.00", personId: me.id },
      { amount: "44.20", personId: sam.id },
    ])
    expect(state.splitMethod).toBe("exact")
    expect(state.participants).toEqual([
      { included: true, personId: me.id, value: "30.20" },
      { included: true, personId: sam.id, value: "54.00" },
    ])

    const input = buildExpenseInput(state)
    expect(input.split.participants).toEqual([
      { person_id: me.id, value: "3020" },
      { person_id: sam.id, value: "5400" },
    ])
  })

  it("keeps every line's id and people so a save never drops a claim", () => {
    const state = stateFromExpense(
      expense({
        items: [
          { amount_minor: 2400, id: "i-1", name: "Pasta", person_ids: [me.id] },
          { amount_minor: 1200, id: "i-2", name: "Wine", person_ids: [] },
        ],
        payers: [{ paid_minor: 3600, person: me }],
        repeat: "none",
        shares: [{ owed_minor: 3600, person: me, value: "" }],
        split_method: "itemized",
        total_minor: 3600,
      }),
      { date: "2026-12-01", mode: "edit" }
    )

    expect(state.items.map((item) => item.id)).toEqual(["i-1", "i-2"])
    expect(buildExpenseInput(state).split).toMatchObject({
      items: [
        { amount_minor: 2400, id: "i-1", name: "Pasta", person_ids: [me.id] },
        { amount_minor: 1200, id: "i-2", name: "Wine", person_ids: [] },
      ],
      method: "itemized",
    })
  })

  it("loads percent values from shares and keeps them", () => {
    const state = stateFromExpense(
      expense({
        shares: [
          { owed_minor: 4210, person: me, value: "50" },
          { owed_minor: 4210, person: sam, value: "50" },
        ],
        split_method: "percent",
      }),
      { date: "2026-12-01", mode: "edit" }
    )

    expect(state.participants.map((participant) => participant.value)).toEqual([
      "50",
      "50",
    ])
    expect(buildExpenseInput(state).split).toMatchObject({
      method: "percent",
      participants: [
        { person_id: me.id, value: "50" },
        { person_id: sam.id, value: "50" },
      ],
    })
  })

  it("loads a payer who owes nothing as an excluded participant", () => {
    const state = stateFromExpense(
      expense({
        payers: [{ paid_minor: 8420, person: sam }],
        shares: [{ owed_minor: 8420, person: me, value: "" }],
        split_method: "equal",
      }),
      { date: "2026-12-01", mode: "edit" }
    )

    expect(state.participants).toEqual([
      { included: true, personId: me.id, value: "" },
      { included: false, personId: sam.id, value: "" },
    ])
    expect(buildExpenseInput(state).split.participants).toEqual([
      { person_id: me.id },
    ])
  })

  it("turns a duplicate into a fresh expense dated today", () => {
    const state = stateFromExpense(
      expense({ receipt_url: "https://example.test/receipt.png" }),
      {
        date: "2026-12-24",
        mode: "duplicate",
      }
    )

    expect(state.mode).toBe("duplicate")
    expect(state.expenseId).toBeNull()
    expect(state.duplicateOfId).toBe("e-1")
    expect(state.date).toBe("2026-12-24")
    expect(state.amount).toBe("84.20")
    expect(state.description).toBe("Dinner at Lupa")
    expect(state.notes).toBe("Great pasta")
    expect(state.payers).toEqual([{ amount: "84.20", personId: me.id }])
    expect(state.receiptUrl).toBeNull()
  })

  it("keeps the receipt and the identifier when editing", () => {
    const state = stateFromExpense(
      expense({ receipt_url: "https://example.test/receipt.png" }),
      { mode: "edit" }
    )

    expect(state.mode).toBe("edit")
    expect(state.expenseId).toBe("e-1")
    expect(state.duplicateOfId).toBeNull()
    expect(state.date).toBe("2026-11-20")
    expect(state.receiptUrl).toBe("https://example.test/receipt.png")
  })
})

describe("buildExpenseInput", () => {
  it("omits the category when nobody picked one", () => {
    const input = buildExpenseInput({ ...stateFor(), description: "Uber" })

    expect(input.category).toBeUndefined()
  })

  it("sends the picked category", () => {
    const input = buildExpenseInput({ ...stateFor(), categoryId: "taxi" })

    expect(input.category).toBe("taxi")
  })

  it("builds equal splits without values", () => {
    const state = {
      ...stateFor(),
      amount: "84.20",
      description: "Dinner",
    }

    expect(buildExpenseInput(state)).toMatchObject({
      currency: "USD",
      date: "2026-11-20",
      description: "Dinner",
      group_id: "g-1",
      payers: [{ paid_minor: 8420, person_id: me.id }],
      repeat: "none",
      split: {
        method: "equal",
        participants: [{ person_id: me.id }, { person_id: sam.id }],
      },
      total_minor: 8420,
    })
  })

  it("evaluates arithmetic in the total", () => {
    const state = { ...stateFor(), amount: "12.50+8*2", description: "Lunch" }

    expect(editorTotalMinor(state)).toBe(2850)
    expect(buildExpenseInput(state).total_minor).toBe(2850)
  })

  it("turns major-unit participant values into minor units", () => {
    const state = expenseEditorReducer(
      { ...stateFor(), amount: "100", description: "Rent" },
      { type: "setSplitMethod", method: "exact" }
    )
    const next = expenseEditorReducer(state, {
      type: "setParticipantValue",
      personId: sam.id,
      value: "25.50",
    })
    const input = buildExpenseInput(next)

    expect(input.split.method).toBe("exact")
    expect(input.split.participants).toEqual([
      { person_id: me.id, value: "5000" },
      { person_id: sam.id, value: "2550" },
    ])
  })

  it("keeps percent and share values as typed decimals", () => {
    const percent = expenseEditorReducer(
      {
        ...stateFor(),
        amount: "100",
        description: "Trip",
      },
      { type: "setSplitMethod", method: "percent" }
    )
    const percentInput = buildExpenseInput(
      expenseEditorReducer(percent, {
        type: "setParticipantValue",
        personId: me.id,
        value: "33.3333",
      })
    )

    expect(percentInput.split.participants?.[0]).toEqual({
      person_id: me.id,
      value: "33.3333",
    })

    const shares = expenseEditorReducer(
      { ...stateFor(), amount: "100", description: "Trip" },
      { type: "setSplitMethod", method: "shares" }
    )
    const sharesInput = buildExpenseInput(
      expenseEditorReducer(shares, {
        type: "setParticipantValue",
        personId: sam.id,
        value: "2",
      })
    )

    expect(sharesInput.split.participants).toEqual([
      { person_id: me.id, value: "1" },
      { person_id: sam.id, value: "2" },
    ])
  })

  it("sends only payers with an amount when multiple people paid", () => {
    let state = expenseEditorReducer(
      {
        ...stateFor(),
        amount: "100",
        description: "Groceries",
      },
      { type: "setMultiplePayers", multiple: true }
    )
    state = expenseEditorReducer(state, {
      type: "setPayerAmount",
      personId: me.id,
      amount: "60",
    })
    state = expenseEditorReducer(state, {
      type: "setPayerAmount",
      personId: sam.id,
      amount: "40",
    })

    expect(buildExpenseInput(state).payers).toEqual([
      { paid_minor: 6000, person_id: me.id },
      { paid_minor: 4000, person_id: sam.id },
    ])
    expect(payerRemainingMinor(state)).toBe(0)
  })

  it("fills the itemized total from items and extras", () => {
    let state = expenseEditorReducer(
      { ...stateFor(), amount: "0", description: "Groceries" },
      { type: "setSplitMethod", method: "itemized" }
    )
    state = expenseEditorReducer(state, { type: "addItem" })
    const first = state.items[0]
    state = expenseEditorReducer(state, {
      type: "setItem",
      key: first?.key ?? "",
      patch: { amount: "24.50", name: "Pasta", personIds: [me.id] },
    })
    state = expenseEditorReducer(state, { type: "addItem" })
    const second = state.items[1]
    state = expenseEditorReducer(state, {
      type: "setItem",
      key: second?.key ?? "",
      patch: { amount: "10.00", name: "Garlic bread", personIds: [sam.id] },
    })
    state = expenseEditorReducer(state, { type: "setExtras", value: "2.00" })

    expect(itemTotalMinor(state)).toBe(3650)
    expect(editorTotalMinor(state)).toBe(3650)
    expect(buildExpenseInput(state).split).toMatchObject({
      extras_minor: 200,
      items: [
        { amount_minor: 2450, name: "Pasta", person_ids: [] },
        { amount_minor: 1000, name: "Garlic bread", person_ids: [] },
      ],
      method: "itemized",
    })
    expect(buildExpenseInput(state).split.participants).toBeUndefined()
    expect(buildExpenseInput(state).total_minor).toBe(3650)
  })
})

describe("switching split methods", () => {
  it("prefills an equal exact split that adds up to the total", () => {
    const state = expenseEditorReducer(
      { ...stateFor(), amount: "84.20", description: "Dinner" },
      { type: "setSplitMethod", method: "exact" }
    )

    expect(state.participants.map((participant) => participant.value)).toEqual([
      "42.10",
      "42.10",
    ])
    expect(remainingToAssign(state)).toEqual({
      kind: "minor",
      remainingMinor: 0,
    })
  })

  it("prefills percentages that add up to exactly 100", () => {
    const state = expenseEditorReducer(
      {
        ...createEditorState({
          currency: "USD",
          date: "2026-11-20",
          meId: me.id,
          personIds: [sam.id, alex.id],
        }),
        amount: "90",
        description: "Dinner",
      },
      { type: "setSplitMethod", method: "percent" }
    )

    expect(state.participants.map((participant) => participant.value)).toEqual([
      "33.3334",
      "33.3333",
      "33.3333",
    ])
    expect(remainingToAssign(state)).toEqual({
      kind: "percent",
      remainingPercent: 0,
    })
  })

  it("prefills shares with the group default weights", () => {
    const state = expenseEditorReducer(stateFor(), {
      type: "setSplitMethod",
      method: "shares",
      weights: { [me.id]: "2", [sam.id]: "1" },
    })

    expect(state.participants.map((participant) => participant.value)).toEqual([
      "2",
      "1",
    ])
  })

  it("starts a member without a weight at the smallest group weight", () => {
    const state = expenseEditorReducer(
      createEditorState({
        currency: "USD",
        date: "2026-11-20",
        groupId: "g-1",
        meId: me.id,
        personIds: [sam.id, alex.id],
      }),
      {
        type: "setSplitMethod",
        method: "shares",
        weights: { [me.id]: "40", [sam.id]: "60", [alex.id]: null },
      }
    )

    expect(state.participants.map((participant) => participant.value)).toEqual([
      "40",
      "60",
      "40",
    ])
  })

  it("starts fresh when switching split methods", () => {
    let state = expenseEditorReducer(
      { ...stateFor(), amount: "84.20", description: "Dinner" },
      { type: "setSplitMethod", method: "exact" }
    )
    state = expenseEditorReducer(state, {
      type: "setParticipantValue",
      personId: sam.id,
      value: "20.00",
    })
    state = expenseEditorReducer(state, {
      type: "setSplitMethod",
      method: "equal",
    })
    state = expenseEditorReducer(state, {
      type: "setSplitMethod",
      method: "exact",
    })

    expect(state.participants.map((p) => p.value)).toEqual(["42.10", "42.10"])
  })

  it("does not carry shares numbers into an adjustment split", () => {
    let state = expenseEditorReducer(stateFor(), {
      type: "setSplitMethod",
      method: "shares",
    })
    state = expenseEditorReducer(state, {
      type: "setParticipantValue",
      personId: sam.id,
      value: "3",
    })
    state = expenseEditorReducer(state, {
      type: "setSplitMethod",
      method: "adjustment",
    })

    expect(state.participants.map((p) => p.value)).toEqual(["0.00", "0.00"])
  })
})

describe("participants", () => {
  it("drops an unticked participant from the split and the items", () => {
    let state = expenseEditorReducer(
      { ...stateFor(), amount: "100", description: "Rent", repeat: "monthly" },
      { type: "setSplitMethod", method: "itemized" }
    )
    state = expenseEditorReducer(state, { type: "addItem" })
    state = expenseEditorReducer(state, {
      type: "toggleParticipant",
      personId: sam.id,
    })

    expect(
      state.participants.find((p) => p.personId === sam.id)?.included
    ).toBe(false)
    expect(state.items[0]?.personIds).toEqual([me.id])
    expect(buildExpenseInput(state).split.participants).toBeUndefined()
  })

  it("gives a re-added participant a usable default value", () => {
    let state = expenseEditorReducer(
      { ...stateFor(), amount: "100", description: "Rent" },
      { type: "setSplitMethod", method: "shares" }
    )
    state = expenseEditorReducer(state, {
      type: "toggleParticipant",
      personId: sam.id,
    })
    state = expenseEditorReducer(state, {
      type: "toggleParticipant",
      personId: sam.id,
    })

    expect(state.participants.find((p) => p.personId === sam.id)?.value).toBe(
      "1"
    )
  })

  it("keeps payers and participants in step when people change", () => {
    let state = expenseEditorReducer(stateFor(), {
      type: "setPeople",
      personIds: [me.id, sam.id, alex.id],
    })
    state = expenseEditorReducer(state, {
      type: "setPayer",
      personId: alex.id,
    })
    state = expenseEditorReducer(state, {
      type: "removePerson",
      personId: alex.id,
    })

    expect(state.peopleIds).toEqual([me.id, sam.id])
    expect(state.payers).toEqual([{ amount: "", personId: me.id }])
    expect(state.participants.map((p) => p.personId)).toEqual([me.id, sam.id])
  })

  it("replaces kept shares with the newly selected group's weights", () => {
    const first = expenseEditorReducer(stateFor(), {
      groupId: "g-1",
      members: [
        { id: me.id, weight: 2 },
        { id: sam.id, weight: 1 },
      ],
      type: "setGroup",
    })
    const second = expenseEditorReducer(first, {
      groupId: "g-2",
      members: [
        { id: me.id, weight: 1 },
        { id: sam.id, weight: 3 },
      ],
      type: "setGroup",
    })

    expect(second.participants.map((p) => p.value)).toEqual(["1", "3"])
  })

  it("clears kept values when the new group has no weights", () => {
    const first = expenseEditorReducer(stateFor(), {
      groupId: "g-1",
      members: [
        { id: me.id, weight: 2 },
        { id: sam.id, weight: 1 },
      ],
      type: "setGroup",
    })
    const second = expenseEditorReducer(first, {
      groupId: "g-2",
      members: [
        { id: me.id, weight: null },
        { id: sam.id, weight: null },
      ],
      type: "setGroup",
    })

    expect(second.splitMethod).toBe("equal")
    expect(second.participants.map((p) => p.value)).toEqual(["", ""])
  })

  it("gives a person added to a shares split one share", () => {
    const shares = expenseEditorReducer(stateFor(), {
      method: "shares",
      type: "setSplitMethod",
    })
    const next = expenseEditorReducer(shares, {
      personIds: [me.id, sam.id, "p-ann"],
      type: "setPeople",
    })

    expect(next.participants.map((p) => p.value)).toEqual(["1", "1", "1"])
  })

  it("gives a person added to an adjustment split 0.00", () => {
    const adjustment = expenseEditorReducer(stateFor(), {
      method: "adjustment",
      type: "setSplitMethod",
    })
    const next = expenseEditorReducer(adjustment, {
      personIds: [me.id, sam.id, "p-ann"],
      type: "setPeople",
    })

    expect(next.participants.map((p) => p.value)).toEqual([
      "0.00",
      "0.00",
      "0.00",
    ])
  })

  it("leaves a person added to an exact split empty", () => {
    const exact = expenseEditorReducer(
      { ...stateFor(), amount: "90", description: "Dinner" },
      { method: "exact", type: "setSplitMethod" }
    )
    const next = expenseEditorReducer(exact, {
      personIds: [me.id, sam.id, "p-ann"],
      type: "setPeople",
    })

    expect(next.participants.map((p) => p.value)).toEqual([
      "45.00",
      "45.00",
      "",
    ])
  })

  it("leaves a person added to a percent split empty", () => {
    const percent = expenseEditorReducer(stateFor(), {
      method: "percent",
      type: "setSplitMethod",
    })
    const next = expenseEditorReducer(percent, {
      personIds: [me.id, sam.id, "p-ann"],
      type: "setPeople",
    })

    expect(next.participants.map((p) => p.value)).toEqual(["50", "50", ""])
  })
})

describe("remainingToAssign", () => {
  it("reports exact money left to assign", () => {
    let state = expenseEditorReducer(
      { ...stateFor(), amount: "84.20", description: "Dinner" },
      { type: "setSplitMethod", method: "exact" }
    )
    state = expenseEditorReducer(state, {
      type: "setParticipantValue",
      personId: sam.id,
      value: "20.00",
    })

    expect(remainingToAssign(state)).toEqual({
      kind: "minor",
      remainingMinor: 2210,
    })
  })

  it("reports the adjustment base pool", () => {
    let state = expenseEditorReducer(
      { ...stateFor(), amount: "90", description: "Dinner" },
      { type: "setSplitMethod", method: "adjustment" }
    )
    state = expenseEditorReducer(state, {
      type: "setParticipantValue",
      personId: me.id,
      value: "10",
    })

    expect(remainingToAssign(state)).toEqual({
      kind: "minor",
      remainingMinor: 8000,
    })
  })

  it("reports shares total, which never needs to reach a target", () => {
    const state = expenseEditorReducer(
      {
        ...stateFor(),
        amount: "90",
        description: "Dinner",
      },
      { type: "setSplitMethod", method: "shares" }
    )

    expect(remainingToAssign(state)).toEqual({
      kind: "shares",
      totalShares: 2,
    })
  })
})

describe("groupDefaultSplit", () => {
  it("uses equal when no member has a weight", () => {
    expect(
      groupDefaultSplit([
        { id: me.id, weight: null },
        { id: sam.id, weight: 0 },
      ])
    ).toEqual({
      method: "equal",
      weights: { [me.id]: null, [sam.id]: null },
    })
  })

  it("uses shares when the group set weights", () => {
    expect(
      groupDefaultSplit([
        { id: me.id, weight: 2 },
        { id: sam.id, weight: 1 },
      ])
    ).toEqual({
      method: "shares",
      weights: { [me.id]: "2", [sam.id]: "1" },
    })
  })
})

describe("nextExpenseState", () => {
  it("keeps the group and people but resets the payer to me and clears the fields", () => {
    const saved = {
      ...stateFor(),
      amount: "84.20",
      description: "Dinner",
      notes: "notes",
      payers: [{ amount: "", personId: sam.id }],
      splitMethod: "equal" as const,
    }
    const next = nextExpenseState(saved, {
      date: "2026-11-20",
      meId: me.id,
    })

    expect(next.mode).toBe("create")
    expect(next.expenseId).toBeNull()
    expect(next.groupId).toBe("g-1")
    expect(next.peopleIds).toEqual([me.id, sam.id])
    expect(next.payers).toEqual([{ amount: "", personId: me.id }])
    expect(next.multiplePayers).toBe(false)
    expect(next.description).toBe("")
    expect(next.amount).toBe("")
    expect(next.notes).toBe("")
  })

  it("defaults to the signed-in payer after a multi-payer expense", () => {
    const next = nextExpenseState(
      {
        ...stateFor(),
        amount: "90",
        description: "Dinner",
        multiplePayers: true,
        payers: [
          { amount: "60", personId: sam.id },
          { amount: "30", personId: me.id },
        ],
      },
      { date: "2026-11-20", meId: me.id }
    )

    expect(next.multiplePayers).toBe(false)
    expect(next.payers).toEqual([{ amount: "", personId: me.id }])
    expect(
      buildExpenseInput({ ...next, amount: "5", description: "Coffee" }).payers
    ).toEqual([{ paid_minor: 500, person_id: me.id }])
  })

  it("prefills split values for the carried method", () => {
    const next = nextExpenseState(
      {
        ...stateFor(),
        amount: "90",
        description: "Dinner",
        splitMethod: "percent",
        participants: [
          { included: true, personId: me.id, value: "50" },
          { included: true, personId: sam.id, value: "50" },
        ],
      },
      { date: "2026-11-20", meId: me.id }
    )

    expect(next.splitMethod).toBe("percent")
    expect(next.participants.map((p) => p.value)).toEqual(["50", "50"])
  })

  it("reapplies the group's default weights to a shares split", () => {
    const next = nextExpenseState(
      { ...stateFor(), description: "Rent", splitMethod: "shares" },
      {
        date: "2026-11-20",
        meId: me.id,
        members: [
          { id: me.id, weight: 2 },
          { id: sam.id, weight: 1 },
        ],
      }
    )

    expect(next.participants.map((p) => p.value)).toEqual(["2", "1"])
  })
})

describe("savedExpenseText", () => {
  it("splits the sentence so the amount can be set in the money face", () => {
    expect(savedExpenseText("added", "Taxi home", 4000, "USD")).toEqual({
      amount: "$40.00",
      lead: "Added Taxi home \u00b7 ",
    })
    expect(savedExpenseText("saved", "Taxi home", 4000, "USD")).toEqual({
      amount: "$40.00",
      lead: "Saved Taxi home \u00b7 ",
    })
  })
})

describe("editorFieldForMessage", () => {
  it("puts an exact-split refusal on the split, not on the amount", () => {
    expect(
      editorFieldForMessage("exact amounts add up to 80.00, total is 84.20")
    ).toBe("split")
  })

  it("puts a membership refusal on the people, not at the top", () => {
    expect(
      editorFieldForMessage("Ada is not a current member of this group")
    ).toBe("with")
  })

  it("puts repeat refusals on the repeat choice, not on the date", () => {
    expect(editorFieldForMessage('repeat: "daily"')).toBe("repeat")
    expect(
      editorFieldForMessage("a repeating expense cannot have unclaimed lines")
    ).toBe("repeat")
  })

  it("puts a category refusal on the category, not on the description", () => {
    expect(editorFieldForMessage("category: nope")).toBe("category")
  })

  it("keeps the payer, amount, description and date sentences where they were", () => {
    expect(
      editorFieldForMessage(
        "Payers paid 90.00, 10.00 short of the 100.00 total."
      )
    ).toBe("payer")
    expect(editorFieldForMessage("Enter an amount.")).toBe("amount")
    expect(editorFieldForMessage("Add a description.")).toBe("description")
    expect(editorFieldForMessage("date is before the group")).toBe("date")
  })
})

describe("savedExpenseUndo", () => {
  const itemized = (overrides: Partial<Expense> = {}): Expense =>
    expense({
      extras_minor: 200,
      items: [
        { amount_minor: 2400, id: "i-1", name: "Pasta", person_ids: [me.id] },
        { amount_minor: 1200, id: "i-2", name: "Wine", person_ids: [sam.id] },
      ],
      shares: [],
      split_method: "itemized",
      total_minor: 3800,
      ...overrides,
    })

  it("deletes when there is no previous version of the expense", () => {
    expect(savedExpenseUndo(null, itemized())).toEqual({ kind: "delete" })
    expect(savedExpenseUndo(itemized({ id: "e-other" }), itemized())).toEqual({
      kind: "delete",
    })
  })

  it("restores the previous version, dropping ids of lines the edit removed", () => {
    const saved = itemized({
      items: [
        { amount_minor: 2400, id: "i-1", name: "Pasta", person_ids: [me.id] },
      ],
      total_minor: 2600,
      updated_at: "2026-11-20T12:00:00Z",
    })

    const undo = savedExpenseUndo(itemized(), saved)

    expect(undo.kind).toBe("restore")
    if (undo.kind !== "restore") {
      return
    }
    expect(undo.expectedUpdatedAt).toBe("2026-11-20T12:00:00Z")
    expect(undo.input.split.items).toEqual([
      { amount_minor: 2400, id: "i-1", name: "Pasta", person_ids: [me.id] },
      { amount_minor: 1200, name: "Wine", person_ids: [sam.id] },
    ])
    expect(undo.input.total_minor).toBe(3800)
    expect(undo.input.description).toBe("Dinner at Lupa")
  })

  it("restores the previous claim setting", () => {
    const previous = itemized({ let_people_claim_items: true })
    const saved = expense({
      let_people_claim_items: false,
      split_method: "equal",
      shares: [
        { owed_minor: 1900, person: me, value: "" },
        { owed_minor: 1900, person: sam, value: "" },
      ],
      items: [],
      total_minor: 3800,
      updated_at: "2026-11-20T12:00:00Z",
    })

    const undo = savedExpenseUndo(previous, saved)

    expect(undo.kind).toBe("restore")
    if (undo.kind !== "restore") {
      return
    }
    expect(undo.input.let_people_claim_items).toBe(true)
    expect(undo.input.split.method).toBe("itemized")
  })

  it("restores an equal expense from the server version", () => {
    const previous = expense({ description: "Old lunch", total_minor: 3000 })
    const saved = expense({
      description: "New lunch",
      total_minor: 4000,
      updated_at: "2026-11-20T12:00:00Z",
    })

    const undo = savedExpenseUndo(previous, saved)

    expect(undo.kind).toBe("restore")
    if (undo.kind !== "restore") {
      return
    }
    expect(undo.input).toMatchObject({
      description: "Old lunch",
      payers: [{ paid_minor: 3000, person_id: me.id }],
      split: {
        method: "equal",
        participants: [{ person_id: me.id }, { person_id: sam.id }],
      },
      total_minor: 3000,
    })
  })
})

describe("submitError", () => {
  it("starts clear, is set by setSubmitError, survives setPanel and clears on a draft change", () => {
    const start = stateFor()
    expect(start.submitError).toBeNull()

    const failed = expenseEditorReducer(start, {
      type: "setSubmitError",
      error: {
        field: "split",
        message: "Amounts add up to $65.00, $5.00 over",
      },
    })
    expect(failed.submitError).toEqual({
      field: "split",
      message: "Amounts add up to $65.00, $5.00 over",
    })

    const panel = expenseEditorReducer(failed, {
      type: "setPanel",
      panel: "split",
    })
    expect(panel.submitError).toEqual(failed.submitError)

    const edited = expenseEditorReducer(panel, {
      type: "setDescription",
      value: "Taxi home",
    })
    expect(edited.submitError).toBeNull()
  })
})

describe("unclaimedLinesError", () => {
  const stateWithOpenLine = (patch: Partial<ExpenseEditorState> = {}) => {
    let state = expenseEditorReducer(
      { ...stateFor(), amount: "0", description: "Dinner" },
      { type: "setSplitMethod", method: "itemized" }
    )
    state = expenseEditorReducer(state, { type: "addItem" })
    state = expenseEditorReducer(state, {
      type: "setItem",
      key: state.items[0]?.key ?? "",
      patch: { amount: "24.00", name: "Pasta" },
    })
    return { ...state, ...patch }
  }

  it("lets a group line wait for someone to claim it", () => {
    const state = stateWithOpenLine({ repeat: "none" })

    expect(unclaimedLinesError(state)).toBeNull()
    expect(hasUnclaimedLines(state)).toBe(true)
  })

  it("refuses an unclaimed line in a direct expense at the split", () => {
    expect(validateExpenseEditor(stateWithOpenLine({ groupId: null }))).toEqual(
      {
        field: "split",
        message: 'item "Pasta" has no people',
      }
    )
  })

  it("blocks a repeating expense with unclaimed lines at the repeat choice", () => {
    expect(
      validateExpenseEditor(stateWithOpenLine({ repeat: "monthly" }))
    ).toEqual({
      field: "repeat",
      message: "a repeating expense cannot have unclaimed lines",
    })
  })

  it("accepts a line once somebody is on it", () => {
    const state = stateWithOpenLine({ repeat: "monthly" })
    const claimed = expenseEditorReducer(state, {
      type: "toggleItemPerson",
      key: state.items[0]?.key ?? "",
      personId: me.id,
    })

    expect(unclaimedLinesError(claimed)).toBeNull()
    expect(hasUnclaimedLines(claimed)).toBe(false)
  })

  it("ignores a line with no name, no amount and nobody", () => {
    const state = stateWithOpenLine({ repeat: "monthly" })
    const claimed = expenseEditorReducer(state, {
      type: "toggleItemPerson",
      key: state.items[0]?.key ?? "",
      personId: me.id,
    })
    const added = expenseEditorReducer(claimed, { type: "addItem" })
    const blank = expenseEditorReducer(added, {
      type: "setItem",
      key: added.items[1]?.key ?? "",
      patch: { personIds: [] },
    })

    expect(unclaimedLinesError(blank)).toBeNull()
    expect(hasUnclaimedLines(blank)).toBe(false)
    expect(validateExpenseEditor(blank)).toBeNull()
  })

  it("says nothing when the split is not itemized", () => {
    const state = stateWithOpenLine({
      repeat: "monthly",
      splitMethod: "equal",
    })

    expect(unclaimedLinesError(state)).toBeNull()
    expect(hasUnclaimedLines(state)).toBe(false)
  })
})

describe("groupRemovalWarning", () => {
  const itemizedState = (patch: Partial<ExpenseEditorState> = {}) => {
    let state = expenseEditorReducer(
      { ...stateFor(), amount: "0", description: "Dinner", groupId: "g-1" },
      { type: "setSplitMethod", method: "itemized" }
    )
    state = expenseEditorReducer(state, { type: "addItem" })
    state = expenseEditorReducer(state, {
      type: "setItem",
      key: state.items[0]?.key ?? "",
      patch: { amount: "24.00", name: "Pasta" },
    })
    return { ...state, ...patch }
  }

  it("warns that items and tax go with the group", () => {
    const warning = groupRemovalWarning(
      itemizedState({ description: "Tasting menu", extras: "3.00" })
    )
    expect(warning).toBe(
      "Tasting menu has 1 item and tax. Without a group the items are removed and it is split equally."
    )
  })

  it("warns about items alone", () => {
    expect(
      groupRemovalWarning(itemizedState({ description: "Tasting menu" }))
    ).toBe(
      "Tasting menu has 1 item. Without a group the items are removed and it is split equally."
    )
  })

  it("warns about tax alone", () => {
    expect(
      groupRemovalWarning(
        itemizedState({
          description: "Tasting menu",
          extras: "3.00",
          items: [],
        })
      )
    ).toBe(
      "Tasting menu has tax. Without a group the tax is removed and it is split equally."
    )
  })

  it("names an untitled expense", () => {
    expect(groupRemovalWarning(itemizedState({ description: "  " }))).toBe(
      "This expense has 1 item. Without a group the items are removed and it is split equally."
    )
  })

  it("stays silent when nothing would be lost", () => {
    expect(groupRemovalWarning(itemizedState({ items: [] }))).toBeNull()
    expect(
      groupRemovalWarning(itemizedState({ splitMethod: "equal" }))
    ).toBeNull()
    expect(groupRemovalWarning(itemizedState({ groupId: null }))).toBeNull()
  })

  it("removeGroup clears the items and tax for good", () => {
    const state = itemizedState({ extras: "3.00" })
    const removed = expenseEditorReducer(state, {
      personIds: state.peopleIds,
      type: "removeGroup",
    })
    expect(removed.groupId).toBeNull()
    expect(removed.items).toEqual([])
    expect(removed.extras).toBe("")
    expect(removed.amount).toBe("27.00")
    expect(removed.splitMethod).toBe("equal")
    const reItemized = expenseEditorReducer(removed, {
      method: "itemized",
      type: "setSplitMethod",
    })
    expect(reItemized.items).toEqual([])
  })
})

describe("helpers", () => {
  it("leaves a deleted person out of a new expense", () => {
    expect(
      liveMembers([
        { id: "p-me", isDeleted: false },
        { id: "p-gone", isDeleted: true },
      ])
    ).toEqual([{ id: "p-me", isDeleted: false }])
  })

  it("has a placeholder for every value-based method", () => {
    expect(splitValuePlaceholder("equal")).toBe("")
    expect(splitValuePlaceholder("exact")).toBe("0.00")
    expect(splitValuePlaceholder("percent")).toBe("0")
    expect(splitValuePlaceholder("shares")).toBe("1")
  })
})

describe("initialState", () => {
  const groups = [
    {
      currency: "EUR",
      id: "g-1",
      members: [
        { id: "p-me", isDeleted: false, weight: 2 },
        { id: "p-sam", isDeleted: false, weight: 1 },
        { id: "p-gone", isDeleted: true, weight: 3 },
      ],
    },
    {
      currency: "CAD",
      id: "g-2",
      members: [
        { id: "p-me", isDeleted: false, weight: null },
        { id: "p-sam", isDeleted: false, weight: null },
      ],
    },
  ]

  it("loads an expense for editing", () => {
    const state = initialState({
      date: "2026-12-01",
      defaultCurrency: "USD",
      expense: expense(),
      expenseId: "e-1",
      groups,
      meId: me.id,
    })

    expect(state?.mode).toBe("edit")
    expect(state?.expenseId).toBe("e-1")
    expect(state?.description).toBe("Dinner at Lupa")
    expect(state?.date).toBe("2026-11-20")
  })

  it("loads an expense for duplicating dated today", () => {
    const state = initialState({
      date: "2026-12-01",
      defaultCurrency: "USD",
      duplicateOfId: "e-1",
      expense: expense(),
      groups,
      meId: me.id,
    })

    expect(state?.mode).toBe("duplicate")
    expect(state?.expenseId).toBeNull()
    expect(state?.duplicateOfId).toBe("e-1")
    expect(state?.date).toBe("2026-12-01")
  })

  it("returns null when an edit or duplicate has no expense", () => {
    expect(
      initialState({
        date: "2026-12-01",
        defaultCurrency: "USD",
        expense: null,
        expenseId: "e-1",
        groups,
        meId: me.id,
      })
    ).toBeNull()
  })

  it("applies the group currency and weighted split on create", () => {
    const state = initialState({
      date: "2026-12-01",
      defaultCurrency: "USD",
      expense: null,
      groupId: "g-1",
      groups,
      meId: me.id,
    })

    expect(state?.mode).toBe("create")
    expect(state?.dirty).toBe(false)
    expect(state?.currency).toBe("EUR")
    expect(state?.peopleIds).toEqual([me.id, sam.id])
    expect(state?.splitMethod).toBe("shares")
    expect(state?.participants.map((participant) => participant.value)).toEqual(
      ["2", "1"]
    )
  })

  it("splits equally for a group without weights", () => {
    const state = initialState({
      date: "2026-12-01",
      defaultCurrency: "USD",
      expense: null,
      groupId: "g-2",
      groups,
      meId: me.id,
    })

    expect(state?.currency).toBe("CAD")
    expect(state?.splitMethod).toBe("equal")
  })

  it("uses the default currency and given people for a direct expense", () => {
    const state = initialState({
      date: "2026-12-01",
      defaultCurrency: "GBP",
      expense: null,
      groups,
      meId: me.id,
      personIds: [sam.id],
    })

    expect(state?.currency).toBe("GBP")
    expect(state?.groupId).toBeNull()
    expect(state?.peopleIds).toEqual([me.id, sam.id])
    expect(state?.splitMethod).toBe("equal")
  })
})

describe("validateExpenseEditor", () => {
  const valid = () => ({
    ...stateFor(),
    amount: "100.00",
    description: "Dinner",
  })

  it("accepts a complete single-payer expense", () => {
    const state = valid()

    expect(validateExpenseEditor(state)).toBeNull()
  })

  it("requires a description", () => {
    const state = { ...valid(), description: "  " }

    expect(validateExpenseEditor(state)).toEqual({
      field: "description",
      message: "Add a description.",
    })
  })

  it("requires at least one person", () => {
    const state = { ...valid(), peopleIds: [] }

    expect(validateExpenseEditor(state)).toEqual({
      field: "with",
      message: "Add at least one person.",
    })
  })

  it("asks for an amount when the amount is empty", () => {
    const state = { ...valid(), amount: "" }

    expect(validateExpenseEditor(state)).toEqual({
      field: "amount",
      message: "Enter an amount.",
    })
  })

  it("reports the amount expression error", () => {
    const state = { ...valid(), amount: "abc" }

    expect(validateExpenseEditor(state)).toEqual({
      field: "amount",
      message: '"a" is not part of an amount.',
    })
  })

  it("rejects multiple payers whose payments do not match the total", () => {
    const state = {
      ...valid(),
      multiplePayers: true,
      payers: [
        { amount: "40.00", personId: me.id },
        { amount: "50.00", personId: sam.id },
      ],
    }

    expect(validateExpenseEditor(state)).toEqual({
      field: "payer",
      message: "Payers paid $90.00, $10.00 short of the $100.00 total.",
    })
  })

  it("accepts multiple payers whose payments match the total", () => {
    const state = {
      ...valid(),
      multiplePayers: true,
      payers: [
        { amount: "40.00", personId: me.id },
        { amount: "60.00", personId: sam.id },
      ],
    }

    expect(validateExpenseEditor(state)).toBeNull()
  })

  it("reports an unfinished amount expression", () => {
    const state = { ...valid(), amount: "12+" }

    expect(validateExpenseEditor(state)).toEqual({
      field: "amount",
      message: "That amount is unfinished.",
    })
  })

  it("names a percent split that does not add up to 100", () => {
    const state = expenseEditorReducer(
      { ...stateFor(), amount: "90", description: "Dinner" },
      { type: "setSplitMethod", method: "percent" }
    )
    const short = expenseEditorReducer(state, {
      type: "setParticipantValue",
      personId: sam.id,
      value: "40",
    })

    expect(validateExpenseEditor(short)).toEqual({
      field: "split",
      message: "Percents add up to 90%, 10% short",
    })
    expect(remainingToAssign(short)).toEqual({
      kind: "percent",
      remainingPercent: 10,
    })
  })

  it("names exact amounts that add up over the total", () => {
    let state = expenseEditorReducer(
      { ...stateFor(), amount: "60.00", description: "Taxi home" },
      { type: "setSplitMethod", method: "exact" }
    )
    state = expenseEditorReducer(state, {
      type: "setParticipantValue",
      personId: me.id,
      value: "35.00",
    })
    state = expenseEditorReducer(state, {
      type: "setParticipantValue",
      personId: sam.id,
      value: "30.00",
    })

    expect(validateExpenseEditor(state)).toEqual({
      field: "split",
      message: "Amounts add up to $65.00, $5.00 over",
    })
  })

  it("names exact amounts that add up short of the total", () => {
    let state = expenseEditorReducer(
      { ...stateFor(), amount: "60.00", description: "Taxi home" },
      { type: "setSplitMethod", method: "exact" }
    )
    state = expenseEditorReducer(state, {
      type: "setParticipantValue",
      personId: sam.id,
      value: "25.00",
    })

    expect(validateExpenseEditor(state)).toEqual({
      field: "split",
      message: "Amounts add up to $55.00, $5.00 short",
    })
  })

  it("requires at least one item for an itemized expense", () => {
    const state = { ...valid(), items: [], splitMethod: "itemized" as const }

    expect(validateExpenseEditor(state)).toEqual({
      field: "split",
      message: "Add at least one item.",
    })
  })

  it("lists every field error at once while keeping the first for one-at-a-time callers", () => {
    const state = {
      ...valid(),
      amount: "",
      description: " ",
      peopleIds: [],
    }

    expect(validateExpenseEditorErrors(state)).toEqual([
      { field: "description", message: "Add a description." },
      { field: "with", message: "Add at least one person." },
      { field: "amount", message: "Enter an amount." },
    ])
    expect(validateExpenseEditor(state)).toEqual({
      field: "description",
      message: "Add a description.",
    })
  })
})

describe("canPreview", () => {
  const valid = () => ({
    ...stateFor(),
    amount: "100.00",
    description: "Dinner",
  })

  const splitBy = (
    method: "adjustment" | "exact" | "percent",
    values: Record<string, string>
  ) => {
    let state = expenseEditorReducer(valid(), {
      type: "setSplitMethod",
      method,
    })
    for (const [personId, value] of Object.entries(values)) {
      state = expenseEditorReducer(state, {
        type: "setParticipantValue",
        personId,
        value,
      })
    }
    return state
  }

  it("still previews when the payers do not match the total", () => {
    const state = {
      ...valid(),
      multiplePayers: true,
      payers: [
        { amount: "40.00", personId: me.id },
        { amount: "50.00", personId: sam.id },
      ],
    }

    expect(canPreview(state)).toBe(true)
  })

  it("waits for an exact split to be fully assigned", () => {
    const state = splitBy("exact", { [me.id]: "0.00", [sam.id]: "90.00" })

    expect(validateExpenseEditor(state)).toEqual({
      field: "split",
      message: "Amounts add up to $90.00, $10.00 short",
    })
    expect(canPreview(state)).toBe(false)
  })

  it("previews an exact split once it is fully assigned", () => {
    const state = splitBy("exact", { [me.id]: "0.00", [sam.id]: "100.00" })

    expect(validateExpenseEditor(state)).toBeNull()
    expect(canPreview(state)).toBe(true)
  })

  it("waits for a percent split to reach one hundred", () => {
    const state = splitBy("percent", { [me.id]: "0", [sam.id]: "90" })

    expect(validateExpenseEditor(state)).toEqual({
      field: "split",
      message: "Percents add up to 90%, 10% short",
    })
    expect(canPreview(state)).toBe(false)
  })

  it("previews a percent split at exactly one hundred", () => {
    const state = splitBy("percent", { [me.id]: "0", [sam.id]: "100" })

    expect(validateExpenseEditor(state)).toBeNull()
    expect(canPreview(state)).toBe(true)
  })

  it("waits when the adjustments go over the total", () => {
    const state = splitBy("adjustment", { [me.id]: "100", [sam.id]: "10" })

    expect(validateExpenseEditor(state)).toEqual({
      field: "split",
      message: "Adjustments add up to $110.00, $10.00 over the total",
    })
    expect(canPreview(state)).toBe(false)
  })

  it("previews adjustments that stay within the total", () => {
    const state = splitBy("adjustment", { [me.id]: "10" })

    expect(validateExpenseEditor(state)).toBeNull()
    expect(canPreview(state)).toBe(true)
  })
})

describe("payerNames", () => {
  const nameFor = (personId: string) =>
    personId === sam.id ? "Sam" : "someone"

  it("names you for a single payer who is me", () => {
    const state = {
      ...stateFor(),
      payers: [{ amount: "", personId: me.id }],
    }

    expect(payerNames(state, me.id, nameFor)).toEqual(["you"])
  })

  it("names the other person for a single payer", () => {
    const state = {
      ...stateFor(),
      payers: [{ amount: "", personId: sam.id }],
    }

    expect(payerNames(state, me.id, nameFor)).toEqual(["Sam"])
  })

  it("lists only multiple payers who paid, with you for me", () => {
    const state = {
      ...stateFor(),
      multiplePayers: true,
      payers: [
        { amount: "40.00", personId: me.id },
        { amount: "50.00", personId: sam.id },
        { amount: "", personId: alex.id },
      ],
      peopleIds: [me.id, sam.id, alex.id],
    }

    expect(payerNames(state, me.id, nameFor)).toEqual(["you", "Sam"])
  })
})

describe("groupSuggestions", () => {
  const groups = [
    { archivedAt: null, id: "active-a" },
    { archivedAt: "2026-12-01T00:00:00Z", id: "archived" },
    { archivedAt: "2026-12-02T00:00:00Z", id: "other-archived" },
    { archivedAt: null, id: "active-b" },
  ]

  it("suggests active groups other than the selected one", () => {
    expect(
      groupSuggestions(groups, "archived").map((group) => group.id)
    ).toEqual(["active-a", "active-b"])
    expect(
      groupSuggestions(groups, "active-a").map((group) => group.id)
    ).toEqual(["active-b"])
    expect(groupSuggestions(groups, null).map((group) => group.id)).toEqual([
      "active-a",
      "active-b",
    ])
  })
})

describe("offsetDateISO", () => {
  it("shifts back a day across a month boundary", () => {
    expect(offsetDateISO(-1, new Date(2026, 2, 1))).toBe("2026-02-28")
  })

  it("shifts forward across a year boundary", () => {
    expect(offsetDateISO(1, new Date(2026, 11, 31))).toBe("2027-01-01")
  })
})
