import { describe, expect, it } from "vitest"

import { expenseEffect } from "./expense-effect"
import type { Expense, Person } from "./generated/model"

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
const third = person("third", "Priya Nair")

type EffectInput = Pick<
  Expense,
  "kind" | "my_effect_minor" | "payers" | "shares" | "total_minor"
>

const effectInput = (overrides: Partial<EffectInput> = {}): EffectInput => ({
  kind: "expense",
  my_effect_minor: 0,
  total_minor: 12000,
  payers: [{ paid_minor: 12000, person: alex }],
  shares: [{ owed_minor: 12000, person: me, value: "" }],
  ...overrides,
})

describe("expenseEffect", () => {
  it("reads a received payment as received, never borrowed", () => {
    expect(
      expenseEffect(
        effectInput({
          kind: "payment",
          my_effect_minor: -500,
          total_minor: 12000,
        }),
        me.id
      )
    ).toEqual({ amountMinor: 12000, label: "You received", tone: "owed" })
  })

  it("reads a payment I made as paid", () => {
    expect(
      expenseEffect(
        effectInput({
          kind: "payment",
          my_effect_minor: 12000,
          payers: [{ paid_minor: 12000, person: me }],
          shares: [{ owed_minor: 12000, person: alex, value: "" }],
        }),
        me.id
      )
    ).toEqual({ amountMinor: 12000, label: "You paid", tone: "owe" })
  })

  it("has no effect for a payment between other people", () => {
    expect(
      expenseEffect(
        effectInput({
          kind: "payment",
          shares: [{ owed_minor: 12000, person: third, value: "" }],
        }),
        me.id
      )
    ).toBeNull()
  })

  it("colors what I lent and what I borrowed on an expense", () => {
    expect(expenseEffect(effectInput({ my_effect_minor: 500 }), me.id)).toEqual(
      {
        amountMinor: 500,
        label: "You lent",
        tone: "owed",
      }
    )
    expect(
      expenseEffect(effectInput({ my_effect_minor: -500 }), me.id)
    ).toEqual({ amountMinor: 500, label: "You borrowed", tone: "owe" })
  })

  it("says nothing when I am involved at zero, and marks me not involved otherwise", () => {
    expect(expenseEffect(effectInput(), me.id)).toBeNull()
    expect(
      expenseEffect(
        effectInput({
          payers: [{ paid_minor: 12000, person: alex }],
          shares: [{ owed_minor: 12000, person: third, value: "" }],
        }),
        me.id
      )
    ).toEqual({ amountMinor: 0, label: "Not involved", tone: "muted" })
  })
})
