import { describe, expect, it } from "vitest"

import type { ShellGroup } from "~/features/shell/shell-data"
import type {
  CurrencyTotalBody,
  FriendBalanceBody,
  MoneyBody,
  Person,
  SuggestionBody,
} from "~/generated/api/model"

import {
  type HomeBalances,
  homeFigures,
  homePeople,
  homeStanding,
  homeSummary,
} from "./dashboard"

const meId = "01a2170c-a600-7820-9233-aa834afaa0f4"

const person = (id: string, name: string): Person => ({
  avatar_url: "",
  email: null,
  id,
  is_deleted: false,
  is_placeholder: false,
  name,
})

const me = person(meId, "Dev User")

const groups: ShellGroup[] = [
  { id: "g1", name: "Lisbon trip" },
  { id: "g2", name: "Maple Street" },
]

const total = (
  currency: string,
  owed: number,
  owe: number,
  net: number
): CurrencyTotalBody => ({
  currency,
  i_owe_minor: owe,
  net_minor: net,
  owed_to_me_minor: owed,
})

const balances = (overrides: Partial<HomeBalances>): HomeBalances => ({
  converted: {
    currency: "USD",
    i_owe_minor: 0,
    net_minor: 0,
    owed_to_me_minor: 0,
    rates_date: "2026-11-26",
  },
  totals: [],
  ...overrides,
})

const friend = (
  id: string,
  name: string,
  amounts: MoneyBody[]
): FriendBalanceBody => ({
  balances: amounts,
  person: person(id, name),
})

const suggestion = (
  from: Person,
  to: Person,
  amountMinor: number,
  groupId: string | null,
  currency = "USD"
): SuggestionBody => ({
  amount_minor: amountMinor,
  currency,
  from,
  group_id: groupId,
  to,
})

describe("homeFigures", () => {
  it("keeps the converted totals and the currencies with money in them", () => {
    const figures = homeFigures(
      balances({
        converted: {
          currency: "USD",
          i_owe_minor: 116652,
          net_minor: -95179,
          owed_to_me_minor: 21473,
          rates_date: "2026-11-26",
        },
        totals: [
          total("USD", 21473, 116652, -95179),
          total("EUR", 12773, 0, 12773),
          total("JPY", 0, 0, 0),
        ],
      })
    )

    expect(figures.converted).toEqual({
      currency: "USD",
      netMinor: -95179,
      oweMinor: 116652,
      owedMinor: 21473,
    })
    expect(figures.rows.map((row) => row.currency)).toEqual(["USD", "EUR"])
    expect(figures.mixedCurrencies).toBe(true)
  })

  it("is not mixed when only one currency holds money", () => {
    const figures = homeFigures(
      balances({ totals: [total("USD", 1000, 0, 1000), total("EUR", 0, 0, 0)] })
    )

    expect(figures.mixedCurrencies).toBe(false)
    expect(figures.rows).toHaveLength(1)
  })

  it("keeps the per-currency rows when conversion is unavailable", () => {
    const figures = homeFigures(
      balances({ converted: null, totals: [total("JPY", 0, 2400, -2400)] })
    )

    expect(figures.converted).toBeNull()
    expect(figures.rows).toEqual([
      { currency: "JPY", netMinor: -2400, oweMinor: 2400, owedMinor: 0 },
    ])
  })

  it("handles an empty ledger", () => {
    expect(
      homeFigures(balances({ converted: null, totals: [] }))
    ).toMatchObject({
      converted: null,
      mixedCurrencies: false,
      rows: [],
    })
    expect(homeFigures(null).rows).toEqual([])
  })
})

describe("homeSummary", () => {
  it("sums both directions in the converted currency", () => {
    const figures = homeFigures(
      balances({
        converted: {
          currency: "USD",
          i_owe_minor: 116652,
          net_minor: -95179,
          owed_to_me_minor: 21473,
          rates_date: "2026-11-26",
        },
        totals: [
          total("USD", 21473, 116652, -95179),
          total("EUR", 12773, 0, 12773),
        ],
      })
    )

    expect(homeSummary(figures)).toEqual([
      { amountMinor: 116652, currency: "USD", direction: "owe" },
      { amountMinor: 21473, currency: "USD", direction: "owed" },
    ])
  })

  it("keeps a line per currency when conversion is unavailable", () => {
    const figures = homeFigures(
      balances({
        converted: null,
        totals: [total("USD", 0, 500, -500), total("EUR", 900, 0, 900)],
      })
    )

    expect(homeSummary(figures)).toEqual([
      { amountMinor: 500, currency: "USD", direction: "owe" },
      { amountMinor: 900, currency: "EUR", direction: "owed" },
    ])
  })

  it("is empty when nothing is outstanding", () => {
    expect(
      homeSummary(homeFigures(balances({ converted: null, totals: [] })))
    ).toEqual([])
  })
})

describe("homePeople", () => {
  const friends = [
    friend("f1", "Sam Rivera", [{ amount_minor: 4210, currency: "USD" }]),
    friend("f2", "Alex Chen", [
      { amount_minor: 12773, currency: "EUR" },
      { amount_minor: -78031, currency: "USD" },
    ]),
    friend("f3", "Priya Nair", [{ amount_minor: 0, currency: "USD" }]),
    friend("f4", "Jordan Blake", [{ amount_minor: 1299, currency: "USD" }]),
  ]

  const suggestions = [
    suggestion(person("f1", "Sam Rivera"), me, 4210, "g1"),
    suggestion(person("f2", "Alex Chen"), me, 12773, "g1", "EUR"),
    suggestion(me, person("f2", "Alex Chen"), 78031, "g2"),
    suggestion(person("f4", "Jordan Blake"), me, 1299, null),
  ]

  it("lists people with money once, largest first", () => {
    const people = homePeople(friends, suggestions, groups, meId)

    expect(people.active.map((entry) => entry.person.name)).toEqual([
      "Alex Chen",
      "Sam Rivera",
      "Jordan Blake",
    ])
    expect(people.settled).toEqual([person("f3", "Priya Nair")])
  })

  it("keeps every currency and both directions on one row", () => {
    const people = homePeople(friends, suggestions, groups, meId)

    expect(people.active[0].balances).toEqual([
      { amount_minor: 12773, currency: "EUR" },
      { amount_minor: -78031, currency: "USD" },
    ])
  })

  it("names the groups behind a balance once, in suggestion order", () => {
    const people = homePeople(friends, suggestions, groups, meId)

    expect(people.active[0].via).toEqual(["Lisbon trip", "Maple Street"])
    expect(people.active[1].via).toEqual(["Lisbon trip"])
    expect(people.active[2].via).toEqual([])
  })

  it("has no via names for a person without a suggestion", () => {
    const people = homePeople(
      [friend("f1", "Sam Rivera", [{ amount_minor: 500, currency: "USD" }])],
      [],
      groups,
      meId
    )

    expect(people.active[0].via).toEqual([])
  })

  it("is empty with no friends", () => {
    expect(homePeople([], [], groups, meId)).toEqual({
      active: [],
      settled: [],
    })
    expect(homePeople(null, null, groups, meId).active).toEqual([])
  })
})

describe("homeStanding", () => {
  const cancellingDebts = homePeople(
    [
      friend("a", "Alice", [{ amount_minor: 2000, currency: "USD" }]),
      friend("b", "Bob", [{ amount_minor: -2000, currency: "USD" }]),
    ],
    [],
    groups,
    meId
  )

  it("is settled when nobody carries a balance", () => {
    const people = homePeople(
      [friend("a", "Alice", [{ amount_minor: 0, currency: "USD" }])],
      [],
      groups,
      meId
    )

    expect(homeStanding(homeFigures(balances({ totals: [] })), people)).toBe(
      "settled"
    )
  })

  it("is even when debts cancel out in the converted currency", () => {
    const figures = homeFigures(
      balances({ totals: [total("USD", 2000, 2000, 0)] })
    )

    expect(homeStanding(figures, cancellingDebts)).toBe("even")
  })

  it("is even when every currency nets out without conversion", () => {
    const figures = homeFigures(
      balances({ converted: null, totals: [total("USD", 2000, 2000, 0)] })
    )

    expect(homeStanding(figures, cancellingDebts)).toBe("even")
  })

  it("has debts when the converted net is not zero", () => {
    const figures = homeFigures(
      balances({
        converted: {
          currency: "USD",
          i_owe_minor: 0,
          net_minor: 2000,
          owed_to_me_minor: 2000,
          rates_date: "2026-11-26",
        },
        totals: [total("USD", 2000, 0, 2000)],
      })
    )

    expect(homeStanding(figures, cancellingDebts)).toBe("debts")
  })

  it("has debts when an unconverted currency still has a net", () => {
    const figures = homeFigures(
      balances({ converted: null, totals: [total("EUR", 12773, 0, 12773)] })
    )

    expect(homeStanding(figures, cancellingDebts)).toBe("debts")
  })
})
