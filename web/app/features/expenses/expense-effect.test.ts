import type { Expense, Payer, Share } from "@chipin/core/generated/model"
import { describe, expect, it } from "vitest"

import { expenseEffect } from "./expense-effect"

const ME = "person-me"
const ALEX = "person-alex"

const person = (id: string, name: string) => ({
  avatar_url: "",
  email: null,
  id,
  is_deleted: false,
  is_placeholder: false,
  name,
})

const payer = (id: string, paidMinor: number): Payer => ({
  paid_minor: paidMinor,
  person: person(id, id),
})

const share = (id: string, owedMinor: number): Share => ({
  owed_minor: owedMinor,
  person: person(id, id),
  value: "",
})

const expense = ({
  myEffectMinor,
  payers,
  shares,
}: {
  myEffectMinor: number
  payers: Payer[]
  shares: Share[]
}): Expense => ({
  category: "coffee",
  comment_count: 0,
  conversion_id: null,
  created_at: "2026-11-24T09:00:00-05:00",
  created_by: person(ME, "Dev User"),
  currency: "USD",
  date: "2026-11-24",
  deleted_at: null,
  description: "Coffee run",
  extras_minor: 0,
  group_id: null,
  group_name: "",
  id: "expense-1",
  items: [],
  kind: "expense",
  my_effect_minor: myEffectMinor,
  notes: "",
  payers,
  rates_date: null,
  receipt_url: null,
  recurring_schedule_id: null,
  repeat: "none",
  shares,
  split_method: "equal",
  total_minor: 1250,
  updated_at: "2026-11-24T09:00:00-05:00",
  updated_by: person(ME, "Dev User"),
})

describe("expenseEffect", () => {
  it("colors what I lent and what I borrowed", () => {
    expect(
      expenseEffect(
        expense({
          myEffectMinor: 500,
          payers: [payer(ME, 1250)],
          shares: [share(ME, 750), share(ALEX, 500)],
        }),
        ME
      )
    ).toEqual({ label: "you lent", tone: "owed" })
    expect(
      expenseEffect(
        expense({
          myEffectMinor: -500,
          payers: [payer(ALEX, 1250)],
          shares: [share(ME, 500), share(ALEX, 750)],
        }),
        ME
      )
    ).toEqual({ label: "you borrowed", tone: "owe" })
  })

  it("says nothing when I am involved but my effect is zero", () => {
    expect(
      expenseEffect(
        expense({
          myEffectMinor: 0,
          payers: [payer(ME, 1250)],
          shares: [share(ME, 1250)],
        }),
        ME
      )
    ).toBeNull()
    expect(
      expenseEffect(
        expense({
          myEffectMinor: 0,
          payers: [payer(ALEX, 1250)],
          shares: [share(ME, 1250)],
        }),
        ME
      )
    ).toBeNull()
  })

  it("marks me not involved when I am neither payer nor participant", () => {
    expect(
      expenseEffect(
        expense({
          myEffectMinor: 0,
          payers: [payer(ALEX, 1250)],
          shares: [share(ALEX, 1250)],
        }),
        ME
      )
    ).toEqual({ label: "not involved", tone: "muted" })
  })

  it("never calls a payment borrowed or lent", () => {
    expect(
      expenseEffect(
        {
          ...expense({
            myEffectMinor: 12000,
            payers: [payer(ALEX, 12000)],
            shares: [share(ME, 12000)],
          }),
          kind: "payment",
        },
        ME
      )
    ).toBeNull()
    expect(
      expenseEffect(
        {
          ...expense({
            myEffectMinor: -12000,
            payers: [payer(ME, 12000)],
            shares: [share(ALEX, 12000)],
          }),
          kind: "payment",
        },
        ME
      )
    ).toBeNull()
  })

  it("treats missing payers and shares as not involved", () => {
    expect(
      expenseEffect(
        {
          ...expense({ myEffectMinor: 0, payers: [], shares: [] }),
          payers: null,
          shares: null,
        },
        ME
      )
    ).toEqual({ label: "not involved", tone: "muted" })
  })
})
