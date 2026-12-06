import { describe, expect, it } from "vitest"

import type { ActivityBody, Expense, Person } from "@/generated/api/model"

import {
  addedByLine,
  createdViaAgent,
  expenseHistorySentence,
  expenseSubtitle,
  formatDetailDate,
  formatDetailTime,
  receiptExtension,
  repeatLabel,
  shareValueLabel,
  splitMethodLabel,
} from "./expense-detail"

const person = (id: string, name: string): Person => ({
  avatar_url: "",
  email: null,
  id,
  is_deleted: false,
  is_placeholder: false,
  name,
})

const me = person("me", "Sam Rivera")
const alex = person("alex", "Alex Chen")

const expense = (overrides: Partial<Expense> = {}): Expense => ({
  category: "dining",
  comment_count: 0,
  conversion_id: null,
  created_at: "2024-11-20T18:30:00Z",
  created_by: me,
  currency: "USD",
  date: "2024-11-20",
  deleted_at: null,
  description: "Tacos",
  extras_minor: 0,
  group_id: "group-1",
  group_name: "Maple Street",
  id: "expense-1",
  items: [],
  kind: "expense",
  my_effect_minor: 1200,
  notes: "",
  payers: [],
  rates_date: null,
  receipt_url: null,
  recurring_schedule_id: null,
  repeat: "none",
  shares: [],
  split_method: "equal",
  total_minor: 2400,
  updated_at: "2024-11-20T18:30:00Z",
  updated_by: me,
  ...overrides,
})

const activity = (overrides: Partial<ActivityBody> = {}): ActivityBody => ({
  actor: alex,
  created_at: "2024-11-20T18:30:00Z",
  expense_id: "expense-1",
  group_id: "group-1",
  group_name: "Maple Street",
  id: "activity-1",
  kind: "expense_created",
  my_effect_minor: 0,
  payload: { expense_description: "Tacos" },
  read: false,
  via_agent: false,
  ...overrides,
})

describe("formatDetailDate", () => {
  it("formats a plain date and a timestamp", () => {
    expect(formatDetailDate("2024-11-20")).toBe("November 20, 2024")
    expect(formatDetailDate("2024-11-20T18:30:00Z")).toBe("November 20, 2024")
  })

  it("leaves unknown values alone", () => {
    expect(formatDetailDate("not a date")).toBe("not a date")
  })
})

describe("formatDetailTime", () => {
  it("leaves unknown values alone", () => {
    expect(formatDetailTime("not a time")).toBe("not a time")
  })
})

describe("expenseSubtitle", () => {
  it("says Direct outside a group", () => {
    expect(expenseSubtitle(expense())).toBe("November 20, 2024 · Maple Street")
    expect(expenseSubtitle(expense({ group_name: "" }))).toBe(
      "November 20, 2024 · Direct"
    )
  })
})

describe("splitMethodLabel", () => {
  it("spells out each method", () => {
    expect(splitMethodLabel("equal")).toBe("equally")
    expect(splitMethodLabel("itemized")).toBe("by item")
    expect(splitMethodLabel("mystery")).toBe("mystery")
  })
})

describe("repeatLabel", () => {
  it("spells out each repeat", () => {
    expect(repeatLabel("biweekly")).toBe("every two weeks")
    expect(repeatLabel("monthly")).toBe("monthly")
  })
})

describe("expenseHistorySentence", () => {
  it("names the actor and the change", () => {
    expect(expenseHistorySentence(activity(), "me")).toBe(
      "Alex Chen added Tacos"
    )
    expect(
      expenseHistorySentence(
        activity({
          kind: "expense_updated",
          payload: { changed_fields: ["total", "date"] },
        }),
        "me"
      )
    ).toBe("Alex Chen changed total, date")
  })

  it("falls back to a plain edit and to a generic update", () => {
    expect(
      expenseHistorySentence(
        activity({
          kind: "expense_updated",
          payload: { changed_fields: [], expense_description: "Tacos" },
        }),
        "me"
      )
    ).toBe("Alex Chen edited Tacos")
    expect(
      expenseHistorySentence(activity({ kind: "group_updated" }), "me")
    ).toBe("Alex Chen updated this entry")
  })

  it("calls me You", () => {
    expect(
      expenseHistorySentence(
        activity({ actor: me, kind: "expense_deleted" }),
        "me"
      )
    ).toBe("You deleted Tacos")
  })

  it("covers comments and payments", () => {
    expect(
      expenseHistorySentence(activity({ kind: "comment_added" }), "me")
    ).toBe("Alex Chen commented")
    expect(
      expenseHistorySentence(activity({ kind: "payment_updated" }), "me")
    ).toBe("Alex Chen edited a payment")
  })
})

describe("createdViaAgent", () => {
  it("is true when the creation came from an agent", () => {
    expect(
      createdViaAgent([activity({ kind: "expense_created", via_agent: true })])
    ).toBe(true)
    expect(createdViaAgent([activity({ kind: "expense_updated" })])).toBe(false)
    expect(createdViaAgent([])).toBe(false)
  })
})

describe("addedByLine", () => {
  it("names the creator and the date", () => {
    expect(addedByLine(expense(), "me", false)).toBe(
      "Added by you on November 20, 2024"
    )
    expect(addedByLine(expense(), "alex", false)).toBe(
      "Added by Sam Rivera on November 20, 2024"
    )
  })

  it("adds the editor, a bare edit, and the agent tag", () => {
    expect(
      addedByLine(
        expense({ updated_at: "2024-11-21T09:00:00Z", updated_by: alex }),
        "me",
        false
      )
    ).toBe("Added by you on November 20, 2024 · edited by Alex Chen")
    expect(
      addedByLine(expense({ updated_at: "2024-11-21T09:00:00Z" }), "me", false)
    ).toBe("Added by you on November 20, 2024 · edited")
    expect(addedByLine(expense(), "me", true)).toBe(
      "Added by you on November 20, 2024 · via agent"
    )
  })

  it("hides edit history once the expense is in the bin", () => {
    expect(
      addedByLine(
        expense({
          deleted_at: "2024-11-22T09:00:00Z",
          updated_at: "2024-11-21T09:00:00Z",
          updated_by: alex,
        }),
        "me",
        false
      )
    ).toBe("Added by you on November 20, 2024")
  })
})

describe("receiptExtension", () => {
  it("names the file after the receipt media type", () => {
    expect(receiptExtension("application/pdf")).toBe("pdf")
    expect(receiptExtension("image/png; charset=binary")).toBe("png")
    expect(receiptExtension("image/jpeg")).toBe("jpg")
    expect(receiptExtension("")).toBe("bin")
    expect(receiptExtension("application/zip")).toBe("bin")
  })
})

describe("shareValueLabel", () => {
  it("shows percent and share counts only", () => {
    expect(shareValueLabel("percent", "25")).toBe("25%")
    expect(shareValueLabel("percent", "")).toBeNull()
    expect(shareValueLabel("shares", "2")).toBe("2 shares")
    expect(shareValueLabel("shares", "1")).toBe("1 share")
    expect(shareValueLabel("shares", "many")).toBeNull()
    expect(shareValueLabel("equal", "2")).toBeNull()
  })
})
