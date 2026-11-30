import { describe, expect, it } from "vitest"

import {
  debtInvolving,
  memberNet,
  myGroupNet,
  percentOf,
  spentByCurrency,
  toCurrencyTotals,
  toDebtLines,
} from "./group-balance"

const person = (id: string, name: string) => ({
  avatar_url: "",
  email: null,
  id,
  is_deleted: false,
  is_placeholder: false,
  name,
})

describe("toCurrencyTotals", () => {
  it("drops zero balances and sorts by currency", () => {
    expect(
      toCurrencyTotals([
        { amount_minor: 0, currency: "EUR" },
        { amount_minor: 4200, currency: "USD" },
        { amount_minor: -1200, currency: "GBP" },
      ])
    ).toEqual([
      { amountMinor: -1200, currency: "GBP" },
      { amountMinor: 4200, currency: "USD" },
    ])
  })

  it("treats a missing list as settled", () => {
    expect(toCurrencyTotals(null)).toEqual([])
  })
})

describe("memberNet", () => {
  const members = [
    {
      balances: [{ amount_minor: 500, currency: "USD" }],
      person: person("p1", "Ann"),
    },
    { balances: null, person: person("p2", "Bob") },
  ]

  it("reads one member's balances", () => {
    expect(memberNet(members, "p1")).toEqual([
      { amountMinor: 500, currency: "USD" },
    ])
  })

  it("returns nothing for a member with no balances", () => {
    expect(memberNet(members, "p2")).toEqual([])
    expect(memberNet(members, "missing")).toEqual([])
  })
})

describe("myGroupNet", () => {
  it("reads one group's balances", () => {
    expect(
      myGroupNet(
        [
          {
            balances: [{ amount_minor: -100, currency: "USD" }],
            group_id: "g1",
          },
          {
            balances: [{ amount_minor: 300, currency: "USD" }],
            group_id: "g2",
          },
        ],
        "g2"
      )
    ).toEqual([{ amountMinor: 300, currency: "USD" }])
  })
})

describe("spentByCurrency", () => {
  it("maps totals to currency amounts, dropping zero spend", () => {
    expect(
      spentByCurrency([
        { currency: "USD", members: [], spent_minor: 0 },
        { currency: "EUR", members: [], spent_minor: 9810 },
      ])
    ).toEqual([{ amountMinor: 9810, currency: "EUR" }])
  })
})

describe("toDebtLines", () => {
  it("maps wire amounts to minor units", () => {
    expect(
      toDebtLines([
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
})

describe("debtInvolving", () => {
  const [mine, theirs] = toDebtLines([
    {
      amount_minor: 100,
      currency: "USD",
      from: person("me", "Me"),
      to: person("p2", "Bob"),
    },
    {
      amount_minor: 200,
      currency: "USD",
      from: person("p1", "Ann"),
      to: person("p2", "Bob"),
    },
  ])

  it("keeps only debts where I am a side", () => {
    expect(debtInvolving([mine, theirs], "me")).toEqual([mine])
  })
})

describe("percentOf", () => {
  it("clamps to 0..100 and treats an empty whole as zero", () => {
    expect(percentOf(5, 10)).toBe(50)
    expect(percentOf(15, 10)).toBe(100)
    expect(percentOf(5, 0)).toBe(0)
  })
})
