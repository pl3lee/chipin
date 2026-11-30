import { describe, expect, it } from "vitest"

import { debtInvolving, groupDebts, percentOf } from "./group-debts"

const person = (id: string, name: string) => ({
  avatar_url: "",
  email: null,
  id,
  is_deleted: false,
  is_placeholder: false,
  name,
})

describe("groupDebts", () => {
  it("maps wire amounts to minor units and keeps both sides", () => {
    expect(
      groupDebts([
        {
          amount_minor: 100,
          currency: "USD",
          from: person("me", "Me"),
          to: person("p2", "Bob"),
        },
      ])
    ).toEqual([
      {
        amountMinor: 100,
        currency: "USD",
        from: person("me", "Me"),
        to: person("p2", "Bob"),
      },
    ])
  })

  it("treats a missing list as settled", () => {
    expect(groupDebts(null)).toEqual([])
  })
})

describe("debtInvolving", () => {
  const debts = groupDebts([
    {
      amount_minor: 100,
      currency: "USD",
      from: person("me", "Me"),
      to: person("p2", "Bob"),
    },
    {
      amount_minor: 200,
      currency: "EUR",
      from: person("p1", "Ann"),
      to: person("me", "Me"),
    },
    {
      amount_minor: 300,
      currency: "USD",
      from: person("p1", "Ann"),
      to: person("p2", "Bob"),
    },
  ])

  it("keeps only the debts where I am a side, in order", () => {
    expect(debtInvolving(debts, "me")).toEqual([debts[0], debts[1]])
  })

  it("returns nothing when I am settled", () => {
    expect(debtInvolving(debts, "p3")).toEqual([])
    expect(debtInvolving(null, "me")).toEqual([])
  })
})

describe("percentOf", () => {
  it("clamps a share into 0–100", () => {
    expect(percentOf(25, 100)).toBe(25)
    expect(percentOf(-5, 100)).toBe(0)
    expect(percentOf(150, 100)).toBe(100)
  })

  it("is zero when the whole is zero", () => {
    expect(percentOf(0, 0)).toBe(0)
    expect(percentOf(10, -1)).toBe(0)
  })
})
