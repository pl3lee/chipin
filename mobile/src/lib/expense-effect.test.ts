import type { Expense, Person } from "@chipin/core/generated/model"
import { describe, expect, it } from "vitest"

import { expenseEffect } from "./expense-effect"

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
  created_at: "2026-11-20T10:00:00Z",
  created_by: me,
  currency: "USD",
  date: "2026-11-20",
  deleted_at: null,
  description: "Dinner",
  extras_minor: 0,
  group_id: "g-1",
  group_name: "Sunset apartment",
  id: "e-1",
  items: [],
  kind: "expense",
  my_effect_minor: 0,
  notes: "",
  payers: [{ paid_minor: 12000, person: alex }],
  rates_date: null,
  receipt_url: null,
  recurring_schedule_id: null,
  repeat: "none",
  shares: [{ owed_minor: 12000, person: me, value: "" }],
  split_method: "equal",
  total_minor: 12000,
  updated_at: "2026-11-20T10:00:00Z",
  updated_by: me,
  ...overrides,
})

describe("expenseEffect", () => {
  it("never calls a payment borrowed or lent", () => {
    const received = expense({
      kind: "payment",
      my_effect_minor: 12000,
    })
    const paid = expense({
      kind: "payment",
      my_effect_minor: -12000,
      payers: [{ paid_minor: 12000, person: me }],
      shares: [{ owed_minor: 12000, person: alex, value: "" }],
    })
    expect(expenseEffect(received, me.id)).toBeNull()
    expect(expenseEffect(paid, me.id)).toBeNull()
  })

  it("still reads a real expense", () => {
    expect(expenseEffect(expense({ my_effect_minor: -500 }), me.id)).toEqual({
      label: "You borrowed",
      tone: "owe",
    })
  })
})
