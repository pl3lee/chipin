import { describe, expect, it } from "vitest"

import type { Expense, Person } from "@/generated/api/model"

import {
  buildExpenseInput,
  createEditorState,
  type ExpenseEditorState,
  editorTotalMinor,
  expenseEditorReducer,
  expensePeople,
  groupDefaultSplit,
  hasUnclaimedLines,
  itemTotalMinor,
  liveMembers,
  nextExpenseState,
  payerRemainingMinor,
  remainingToAssign,
  splitValuePlaceholder,
  stateFromExpense,
  validateExpenseEditor,
} from "./expense-editor-state"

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

describe("expensePeople", () => {
  it("keeps a deleted person who is only on the expense", () => {
    const deleted: Person = {
      ...alex,
      email: null,
      is_deleted: true,
      name: "Deleted user",
    }

    const people = expensePeople(
      expense({
        payers: [{ paid_minor: 1000, person: deleted }],
        shares: [
          { owed_minor: 1000, person: deleted, value: "" },
          { owed_minor: 1000, person: me, value: "" },
        ],
      })
    )

    expect(people.map((entry) => entry.id).sort()).toEqual(
      [deleted.id, me.id].sort()
    )
    expect(people.find((entry) => entry.id === deleted.id)?.isDeleted).toBe(
      true
    )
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
      })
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

  it("loads percent values from shares and keeps them", () => {
    const state = stateFromExpense(
      expense({
        shares: [
          { owed_minor: 4210, person: me, value: "50" },
          { owed_minor: 4210, person: sam, value: "50" },
        ],
        split_method: "percent",
      })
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
      })
    )

    expect(state.participants).toEqual([
      { included: true, personId: me.id, value: "" },
      { included: false, personId: sam.id, value: "" },
    ])
    expect(buildExpenseInput(state).split.participants).toEqual([
      { person_id: me.id },
    ])
  })

  it("copies the expense into a fresh one dated today for a duplicate", () => {
    const state = stateFromExpense(
      expense({ receipt_url: "https://example.test/receipt.png" }),
      { date: "2026-12-24", mode: "duplicate" }
    )

    expect(state.mode).toBe("duplicate")
    expect(state.expenseId).toBeNull()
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

  it("sends each line's id and people, so a save keeps every claim", () => {
    const state = stateFromExpense(
      expense({
        items: [
          { amount_minor: 2400, id: "i-1", name: "Pasta", person_ids: [me.id] },
          { amount_minor: 5400, id: "i-2", name: "Wine", person_ids: [] },
        ],
        split_method: "itemized",
        total_minor: 7800,
      })
    )

    expect(state.items.map((line) => line.id)).toEqual(["i-1", "i-2"])
    expect(buildExpenseInput(state).split.items).toEqual([
      {
        amount_minor: 2400,
        id: "i-1",
        name: "Pasta",
        person_ids: [me.id],
      },
      { amount_minor: 5400, id: "i-2", name: "Wine", person_ids: [] },
    ])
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
        { amount_minor: 2450, name: "Pasta", person_ids: [me.id] },
        { amount_minor: 1000, name: "Garlic bread", person_ids: [sam.id] },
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

  it("keeps existing values when switching back and forth", () => {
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

    expect(state.participants[1]?.value).toBe("20.00")
  })
})

describe("participants", () => {
  it("drops an unticked participant from the split and the items", () => {
    let state = expenseEditorReducer(
      { ...stateFor(), amount: "100", description: "Rent" },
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
      memberIds: [me.id, sam.id],
      type: "setGroup",
      weights: { [me.id]: "2", [sam.id]: "1" },
    })
    const second = expenseEditorReducer(first, {
      groupId: "g-2",
      memberIds: [me.id, sam.id],
      type: "setGroup",
      weights: { [me.id]: "1", [sam.id]: "3" },
    })

    expect(second.participants.map((p) => p.value)).toEqual(["1", "3"])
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

describe("liveMembers", () => {
  it("leaves a deleted person out of a new expense", () => {
    expect(
      liveMembers([
        { id: "p-me", isDeleted: false },
        { id: "p-gone", isDeleted: true },
      ])
    ).toEqual([{ id: "p-me", isDeleted: false }])
  })
})

describe("groupDefaultSplit", () => {
  it("uses equal when no member has a weight", () => {
    expect(
      groupDefaultSplit([
        { personId: me.id, weight: null },
        { personId: sam.id, weight: 0 },
      ])
    ).toEqual({
      method: "equal",
      weights: { [me.id]: null, [sam.id]: null },
    })
  })

  it("uses shares when the group set weights", () => {
    expect(
      groupDefaultSplit([
        { personId: me.id, weight: 2 },
        { personId: sam.id, weight: 1 },
      ])
    ).toEqual({
      method: "shares",
      weights: { [me.id]: "2", [sam.id]: "1" },
    })
  })
})

describe("nextExpenseState", () => {
  it("keeps the group, people and payer but clears the fields", () => {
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
    expect(next.payers).toEqual([{ amount: "", personId: sam.id }])
    expect(next.description).toBe("")
    expect(next.amount).toBe("")
    expect(next.notes).toBe("")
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
        weights: { [me.id]: "2", [sam.id]: "1" },
      }
    )

    expect(next.participants.map((p) => p.value)).toEqual(["2", "1"])
  })
})

describe("helpers", () => {
  it("has a placeholder for every value-based method", () => {
    expect(splitValuePlaceholder("equal")).toBe("")
    expect(splitValuePlaceholder("exact")).toBe("0.00")
    expect(splitValuePlaceholder("percent")).toBe("0")
    expect(splitValuePlaceholder("shares")).toBe("1")
  })
})

describe("validateExpenseEditor", () => {
  it("asks for a description first", () => {
    expect(validateExpenseEditor({ ...stateFor(), amount: "10" })).toEqual({
      field: "description",
      message: "Add a description.",
    })
  })

  it("asks for at least one person", () => {
    const state = {
      ...createEditorState({
        currency: "USD",
        date: "2026-11-20",
        meId: me.id,
      }),
      amount: "10",
      description: "Dinner",
      peopleIds: [],
      participants: [],
    }

    expect(validateExpenseEditor(state)).toEqual({
      field: "with",
      message: "Add at least one person.",
    })
  })

  it("reports an empty amount and a broken expression", () => {
    expect(
      validateExpenseEditor({ ...stateFor(), description: "Dinner" })
    ).toEqual({ field: "amount", message: "Enter an amount." })
    expect(
      validateExpenseEditor({
        ...stateFor(),
        amount: "12+",
        description: "Dinner",
      })
    ).toEqual({ field: "amount", message: "That amount is unfinished." })
  })

  it("reports payers that do not add up to the total", () => {
    let state = expenseEditorReducer(
      { ...stateFor(), amount: "84.20", description: "Dinner" },
      { type: "setMultiplePayers", multiple: true }
    )
    state = expenseEditorReducer(state, {
      type: "setPayerAmount",
      personId: me.id,
      amount: "80",
    })

    expect(validateExpenseEditor(state)).toEqual({
      field: "payer",
      message: "Payers paid $80.00, total is $84.20.",
    })
  })

  it("requires an item when the split is itemized", () => {
    const empty = expenseEditorReducer(
      { ...stateFor(), amount: "0", description: "Groceries" },
      { type: "setSplitMethod", method: "itemized" }
    )
    expect(validateExpenseEditor(empty)).toEqual({
      field: "split",
      message: "Add at least one item.",
    })

    const withItem = expenseEditorReducer(empty, { type: "addItem" })
    expect(validateExpenseEditor(withItem)).toBeNull()
  })

  const stateWithOpenLine = (patch: Partial<ExpenseEditorState> = {}) => {
    const base = expenseEditorReducer(
      { ...stateFor(), amount: "0", description: "Groceries", repeat: "none" },
      { type: "setSplitMethod", method: "itemized" }
    )
    const withItem = expenseEditorReducer(base, { type: "addItem" })
    const line = withItem.items[0]
    const open = expenseEditorReducer(withItem, {
      type: "setItem",
      key: line?.key ?? "",
      patch: { amount: "12.00", name: "Pasta", personIds: [] },
    })

    return { ...open, ...patch }
  }

  it("lets a group line wait for someone to claim it", () => {
    const state = stateWithOpenLine()

    expect(validateExpenseEditor(state)).toBeNull()
    expect(hasUnclaimedLines(state)).toBe(true)
  })

  it("refuses an open line in a direct expense", () => {
    expect(validateExpenseEditor(stateWithOpenLine({ groupId: null }))).toEqual(
      { field: "split", message: 'item "Pasta" has no people' }
    )
  })

  it("blocks a repeating expense with an open line", () => {
    expect(
      validateExpenseEditor(stateWithOpenLine({ repeat: "monthly" }))
    ).toEqual({
      field: "split",
      message: "a repeating expense cannot have unclaimed lines",
    })
  })

  it("ignores a blank row the save leaves out", () => {
    const open = stateWithOpenLine({ repeat: "monthly" })
    const claimed = expenseEditorReducer(open, {
      type: "toggleItemPerson",
      key: open.items[0]?.key ?? "",
      personId: me.id,
    })
    const added = expenseEditorReducer(claimed, { type: "addItem" })
    const blank = expenseEditorReducer(added, {
      type: "setItem",
      key: added.items[1]?.key ?? "",
      patch: { personIds: [] },
    })

    expect(hasUnclaimedLines(blank)).toBe(false)
    expect(validateExpenseEditor(blank)).toBeNull()
  })

  it("leaves split math the server owns to the preview", () => {
    const state = expenseEditorReducer(
      { ...stateFor(), amount: "90", description: "Dinner" },
      { type: "setSplitMethod", method: "percent" }
    )
    const short = expenseEditorReducer(state, {
      type: "setParticipantValue",
      personId: sam.id,
      value: "40",
    })

    expect(validateExpenseEditor(short)).toBeNull()
    expect(remainingToAssign(short)).toEqual({
      kind: "percent",
      remainingPercent: 10,
    })
  })
})
