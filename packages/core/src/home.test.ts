import { describe, expect, it } from "vitest"
import type {
  CurrencyTotalBody,
  FriendBalanceBody,
  MoneyBody,
  Person,
} from "./generated/model"

import {
  HOME_SUMMARY_LABELS,
  type HomeBalances,
  homeConversionBreakdown,
  homeConversionLine,
  homeConversionParts,
  homeConversionSourceCurrencies,
  homeConversionSuffix,
  homeDatedConversionLine,
  homeFigures,
  homeNetEstimateSentence,
  homeNetGroups,
  homePeople,
  homePersonApproxLine,
  homePersonApproxParts,
  homePersonBalanceLine,
  homePersonBalanceParts,
  homePersonCanSettle,
  homePersonSourcesLine,
  homeStanding,
  homeSummary,
  homeSummaryGroups,
} from "./home"

const person = (id: string, name: string): Person => ({
  avatar_url: "",
  email: null,
  id,
  is_deleted: false,
  is_placeholder: false,
  name,
})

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
      ratesDate: "2026-11-26",
    })
    expect(figures.rows.map((row) => row.currency)).toEqual(["USD", "EUR"])
  })

  it("drops currencies with no money", () => {
    const figures = homeFigures(
      balances({ totals: [total("USD", 1000, 0, 1000), total("EUR", 0, 0, 0)] })
    )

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
  const friends: FriendBalanceBody[] = [
    {
      balances: [{ amount_minor: 4210, currency: "USD" }],
      groups: [
        {
          balances: [{ amount_minor: 4210, currency: "USD" }],
          group_id: "g1",
          group_name: "Lisbon trip",
        },
      ],
      person: person("f1", "Sam Rivera"),
    },
    {
      balances: [
        { amount_minor: 12773, currency: "EUR" },
        { amount_minor: -78031, currency: "USD" },
      ],
      groups: [
        {
          balances: [{ amount_minor: 12773, currency: "EUR" }],
          group_id: "g1",
          group_name: "Lisbon trip",
        },
        {
          balances: [{ amount_minor: -78031, currency: "USD" }],
          group_id: "g2",
          group_name: "Maple Street",
        },
      ],
      person: person("f2", "Alex Chen"),
    },
    friend("f3", "Priya Nair", [{ amount_minor: 0, currency: "USD" }]),
    {
      balances: [{ amount_minor: 1299, currency: "USD" }],
      direct: [{ amount_minor: 1299, currency: "USD" }],
      person: person("f4", "Jordan Blake"),
    },
  ]

  it("lists people with money once, largest first", () => {
    const people = homePeople(friends)

    expect(people.active.map((entry) => entry.person.name)).toEqual([
      "Alex Chen",
      "Sam Rivera",
      "Jordan Blake",
    ])
    expect(people.settled).toEqual([person("f3", "Priya Nair")])
  })

  it("keeps every currency and both directions on one row", () => {
    const people = homePeople(friends)

    expect(people.active[0]?.balances).toEqual([
      { amountMinor: 12773, currency: "EUR" },
      { amountMinor: -78031, currency: "USD" },
    ])
  })

  it("builds sources from the breakdown, keyed by group id, signed, largest first", () => {
    const people = homePeople(friends)
    const alex = people.active[0]
    if (!alex) {
      throw new Error("Alex Chen row missing")
    }

    expect(alex.sources).toEqual([
      {
        amountMinor: -78031,
        currency: "USD",
        groupId: "g2",
        label: "Maple Street",
      },
      {
        amountMinor: 12773,
        currency: "EUR",
        groupId: "g1",
        label: "Lisbon trip",
      },
    ])
    expect(homePersonSourcesLine(alex)).toBe(
      "Maple Street, you owe $780.31 · Lisbon trip, owes you €127.73"
    )
    expect(people.active[2]?.sources).toEqual([
      { amountMinor: 1299, currency: "USD", groupId: null, label: "Direct" },
    ])
  })

  it("keeps two groups that share a label as separate sources", () => {
    const people = homePeople([
      {
        balances: [{ amount_minor: 3000, currency: "USD" }],
        groups: [
          {
            balances: [{ amount_minor: 1000, currency: "USD" }],
            group_id: "w1",
            group_name: "Weekend",
          },
          {
            balances: [{ amount_minor: 2000, currency: "USD" }],
            group_id: "w2",
            group_name: "Weekend",
          },
        ],
        person: person("f9", "Sam Rivera"),
      },
    ])

    expect(people.active[0]?.sources).toEqual([
      {
        amountMinor: 2000,
        currency: "USD",
        groupId: "w2",
        label: "Weekend",
      },
      {
        amountMinor: 1000,
        currency: "USD",
        groupId: "w1",
        label: "Weekend",
      },
    ])
    expect(people.active[0] && homePersonSourcesLine(people.active[0])).toBe(
      "Weekend $20.00 · Weekend $10.00"
    )
  })

  it("joins both directions from one source with and", () => {
    const people = homePeople([
      {
        balances: [
          { amount_minor: -27699, currency: "JPY" },
          { amount_minor: 1767, currency: "CAD" },
        ],
        groups: [
          {
            balances: [
              { amount_minor: -27699, currency: "JPY" },
              { amount_minor: 1767, currency: "CAD" },
            ],
            group_id: "g1",
            group_name: "Kyoto trip",
          },
        ],
        person: person("f10", "Sam Rivera"),
      },
    ])
    expect(people.active[0] && homePersonSourcesLine(people.active[0])).toBe(
      "Kyoto trip, you owe ¥27,699 and owes you CA$17.67"
    )
  })

  it("keeps same-name sources separate in two currencies", () => {
    const row = homePeople([
      {
        balances: [
          { amount_minor: 3000, currency: "USD" },
          { amount_minor: 500, currency: "EUR" },
        ],
        groups: [
          {
            balances: [
              { amount_minor: 1000, currency: "USD" },
              { amount_minor: 500, currency: "EUR" },
            ],
            group_id: "same-name-a",
            group_name: "Weekend",
          },
          {
            balances: [{ amount_minor: 2000, currency: "USD" }],
            group_id: "same-name-b",
            group_name: "Weekend",
          },
        ],
        person: person("f11", "Lee"),
      },
    ]).active[0]
    expect(row).toBeDefined()
    if (!row) throw new Error("Expected friend row")
    expect(homePersonSourcesLine(row)).toBe(
      "Weekend $20.00 · Weekend $10.00 and €5.00"
    )
  })

  it("allows settling only when a balance is owed by me", () => {
    const people = homePeople([
      friend("f1", "Alex", [{ amount_minor: -500, currency: "USD" }]),
      friend("f2", "Sam", [{ amount_minor: 500, currency: "USD" }]),
    ])
    const [owes, owed] = people.active
    expect(owes).toBeDefined()
    expect(owed).toBeDefined()
    if (!owes || !owed) throw new Error("Expected two active friends")
    expect(homePersonCanSettle(owes)).toBe(true)
    expect(homePersonCanSettle(owed)).toBe(false)
  })

  it("has no sources without a breakdown", () => {
    const people = homePeople([
      friend("f1", "Sam Rivera", [{ amount_minor: 500, currency: "USD" }]),
    ])

    expect(people.active[0]?.sources).toEqual([])
  })

  it("is empty with no friends", () => {
    expect(homePeople([])).toEqual({ active: [], settled: [] })
    expect(homePeople(null).active).toEqual([])
  })
})

describe("homePeople with two people called Noor Haddad", () => {
  it("lists the signed-up Noor and the name-only placeholder as two rows", () => {
    const member: Person = {
      ...person("member-noor", "Noor Haddad"),
      email: "noor@example.com",
    }
    const placeholder: Person = {
      ...person("placeholder-noor", "Noor Haddad"),
      is_placeholder: true,
    }
    const friends: FriendBalanceBody[] = [
      {
        balances: [{ amount_minor: 6000, currency: "USD" }],
        groups: [
          {
            balances: [{ amount_minor: 6000, currency: "USD" }],
            group_id: "g1",
            group_name: "Sunset apartment",
          },
        ],
        person: member,
      },
      {
        balances: [{ amount_minor: 4000, currency: "USD" }],
        direct: [{ amount_minor: 4000, currency: "USD" }],
        person: placeholder,
      },
    ]

    const people = homePeople(friends)
    const [signedUp, nameOnly] = people.active
    if (!signedUp || !nameOnly) {
      throw new Error("both Noor rows missing")
    }

    expect(people.active.map((entry) => entry.person.id)).toEqual([
      "member-noor",
      "placeholder-noor",
    ])
    expect(nameOnly.person.is_placeholder).toBe(true)
    expect(homePersonSourcesLine(signedUp)).toBe("Sunset apartment $60.00")
    expect(homePersonSourcesLine(nameOnly)).toBe("Direct $40.00")
  })
})

describe("homeConversionLine", () => {
  it("keeps the legacy disclosure used by the mobile conversion action", () => {
    const figures = homeFigures(
      balances({
        totals: [
          total("USD", 0, 1000, -1000),
          total("EUR", 4000, 0, 4000),
          total("GBP", 0, 1000, -1000),
        ],
      })
    )

    expect(homeConversionLine(figures)).toBe(
      "Includes €40.00 and £10.00, converted at today's rate."
    )
  })
})

describe("homeDatedConversionLine", () => {
  it("names the converted part in its original currency", () => {
    const figures = homeFigures(
      balances({
        converted: {
          currency: "USD",
          i_owe_minor: 0,
          net_minor: -95179,
          owed_to_me_minor: 0,
          rates_date: "2026-11-26",
        },
        totals: [total("USD", 0, 100000, -100000), total("EUR", 4821, 0, 4821)],
      })
    )

    expect(homeConversionParts(figures)).toEqual([
      { amountMinor: 4821, currency: "EUR", direction: "owed" },
    ])
    expect(homeDatedConversionLine(figures)).toBe(
      "Includes €48.21, converted at rates from November 26, 2026."
    )
    expect(homeConversionSuffix(figures)).toBe(
      ", converted at rates from November 26, 2026."
    )
    expect(homeNetEstimateSentence(figures)).toBe(
      "Estimated total in USD. You owe $951.79."
    )
  })

  it("joins several converted currencies with commas, a final and and the rate clause", () => {
    const figures = homeFigures(
      balances({
        totals: [
          total("USD", 0, 1000, -1000),
          total("EUR", 4000, 0, 4000),
          total("GBP", 0, 1000, -1000),
        ],
      })
    )

    expect(homeDatedConversionLine(figures)).toBe(
      "Includes €40.00 and £10.00, converted at rates from November 26, 2026."
    )
  })

  it("keeps both sides of a foreign currency whose net is zero", () => {
    const figures = homeFigures(
      balances({
        totals: [total("USD", 0, 1000, -1000), total("EUR", 4000, 4000, 0)],
      })
    )

    expect(homeConversionParts(figures)).toEqual([
      { amountMinor: 4000, currency: "EUR", direction: "owed" },
      { amountMinor: 4000, currency: "EUR", direction: "owe" },
    ])
    expect(homeDatedConversionLine(figures)).toBe(
      "Includes €40.00 owed to you and €40.00 you owe, converted at rates from November 26, 2026."
    )
  })

  it("joins three or more currencies with an Oxford comma", () => {
    const figures = homeFigures(
      balances({
        totals: [
          total("USD", 0, 1000, -1000),
          total("CAD", 20000, 0, 20000),
          total("EUR", 12773, 0, 12773),
          total("JPY", 2400, 0, 2400),
        ],
      })
    )

    expect(homeDatedConversionLine(figures)).toBe(
      "Includes CA$200.00, €127.73, and ¥2,400, converted at rates from November 26, 2026."
    )
  })

  it("is absent when nothing was converted", () => {
    const onlyTarget = homeFigures(
      balances({ totals: [total("USD", 1000, 0, 1000)] })
    )
    const notConverted = homeFigures(
      balances({
        converted: null,
        totals: [total("EUR", 4000, 0, 4000)],
      })
    )

    expect(homeConversionLine(onlyTarget)).toBeNull()
    expect(homeConversionLine(notConverted)).toBeNull()
    expect(homeDatedConversionLine(onlyTarget)).toBeNull()
    expect(homeDatedConversionLine(notConverted)).toBeNull()
    expect(homeConversionSuffix(onlyTarget)).toBeNull()
    expect(homeNetEstimateSentence(onlyTarget)).toBeNull()
    expect(homeNetEstimateSentence(notConverted)).toBeNull()
  })
})

describe("homePersonBalance", () => {
  it("merges same-direction currencies in the row phrase", () => {
    const alex = homePeople([
      {
        balances: [
          { amount_minor: 20000, currency: "CAD" },
          { amount_minor: 60000, currency: "THB" },
          { amount_minor: -78031, currency: "USD" },
        ],
        person: person("f1", "Alex Chen"),
      },
    ]).active[0]
    if (!alex) {
      throw new Error("Alex row missing")
    }
    expect(homePersonBalanceLine(alex)).toBe(
      "owes you CA$200.00 and ฿600.00, and you owe $780.31"
    )
    expect(homePersonBalanceParts(alex)).toEqual([
      { kind: "text", text: "owes you " },
      { amountMinor: 20000, currency: "CAD", direction: "owed", kind: "money" },
      { kind: "text", text: " and " },
      { amountMinor: 60000, currency: "THB", direction: "owed", kind: "money" },
      { kind: "text", text: ", and you owe " },
      { amountMinor: 78031, currency: "USD", direction: "owe", kind: "money" },
    ])
  })
})

describe("HOME_SUMMARY_LABELS", () => {
  it("uses the same sentence-case phrase as the balance sentence", () => {
    expect(HOME_SUMMARY_LABELS).toEqual({
      owe: "you owe",
      owed: "you are owed",
    })
  })
})

describe("homeSummaryGroups and homeNetGroups", () => {
  it("groups amounts by direction so a direction is named once", () => {
    const figures = homeFigures(
      balances({
        converted: null,
        totals: [
          total("USD", 0, 500, -500),
          total("EUR", 0, 400, -400),
          total("CAD", 900, 0, 900),
        ],
      })
    )
    expect(homeSummaryGroups(figures)).toEqual([
      {
        amounts: [
          { amountMinor: 500, currency: "USD" },
          { amountMinor: 400, currency: "EUR" },
        ],
        direction: "owe",
      },
      {
        amounts: [{ amountMinor: 900, currency: "CAD" }],
        direction: "owed",
      },
    ])
    expect(homeNetGroups(figures)).toEqual([
      {
        amounts: [
          { amountMinor: 500, currency: "USD" },
          { amountMinor: 400, currency: "EUR" },
        ],
        direction: "owe",
      },
      {
        amounts: [{ amountMinor: 900, currency: "CAD" }],
        direction: "owed",
      },
    ])
  })
})

describe("homePersonApprox", () => {
  it("keeps the direction words on the approximate net", () => {
    const alex = homePeople([
      {
        balances: [
          { amount_minor: 20000, currency: "CAD" },
          { amount_minor: -78031, currency: "USD" },
        ],
        converted: {
          amount_minor: -46065,
          currency: "USD",
          rates_date: "2026-01-15",
        },
        person: person("f1", "Alex Chen"),
      },
    ]).active[0]
    if (!alex) {
      throw new Error("Alex row missing")
    }
    expect(homePersonApproxLine(alex)).toBe("≈ you owe $460.65")
    expect(homePersonApproxParts(alex)).toEqual([
      { kind: "text", text: "≈ you owe " },
      { amountMinor: 46065, currency: "USD", direction: "owe", kind: "money" },
    ])
  })
})

describe("homeConversionBreakdown", () => {
  it("turns each converted part into its target amount with the rate date", () => {
    const figures = homeFigures(
      balances({
        converted: {
          currency: "USD",
          i_owe_minor: 0,
          net_minor: 0,
          owed_to_me_minor: 0,
          rates_date: "2026-11-26",
        },
        totals: [
          total("USD", 0, 0, 0),
          total("EUR", 4000, 0, 4000),
          total("THB", 60000, 0, 60000),
        ],
      })
    )
    expect(homeConversionSourceCurrencies(figures)).toEqual(["EUR", "THB"])
    expect(
      homeConversionBreakdown(figures, (source, target) =>
        source === "EUR"
          ? "1.25"
          : source === "THB" && target === "USD"
            ? "0.03"
            : null
      )
    ).toEqual({
      currency: "USD",
      ratesDate: "2026-11-26",
      rows: [
        {
          amountMinor: 4000,
          convertedAmountMinor: 5000,
          currency: "EUR",
          direction: "owed",
        },
        {
          amountMinor: 60000,
          convertedAmountMinor: 1800,
          currency: "THB",
          direction: "owed",
        },
      ],
    })
  })

  it("leaves a missing rate unset and is absent without a conversion", () => {
    const figures = homeFigures(
      balances({
        totals: [total("USD", 0, 0, 0), total("EUR", 4000, 0, 4000)],
      })
    )
    expect(
      homeConversionBreakdown(figures, () => null)?.rows[0]
        ?.convertedAmountMinor
    ).toBeNull()
    expect(
      homeConversionBreakdown(
        homeFigures(balances({ converted: null, totals: [] })),
        () => "1"
      )
    ).toBeNull()
  })
})

describe("homeStanding", () => {
  const cancellingDebts = homePeople([
    friend("a", "Alice", [{ amount_minor: 2000, currency: "USD" }]),
    friend("b", "Bob", [{ amount_minor: -2000, currency: "USD" }]),
  ])

  it("is settled when nobody carries a balance", () => {
    const people = homePeople([
      friend("a", "Alice", [{ amount_minor: 0, currency: "USD" }]),
    ])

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
