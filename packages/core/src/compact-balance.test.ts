import { describe, expect, it } from "vitest"
import {
  commonRatesDate,
  compactBalance,
  compactSectionTitle,
  homeBalanceSections,
} from "./compact-balance"
import type { ConvertedAmount } from "./conversion"
import type { HomePerson } from "./home"

const converted = (
  currency: string,
  amountMinor: number,
  ratesDate = "2026-12-20"
): ConvertedAmount => ({ amountMinor, currency, ratesDate })

const bal = (c: string, n: number) => ({ amountMinor: n, currency: c })

const homePerson = (
  id: string,
  balances: HomePerson["balances"]
): HomePerson => ({
  balances,
  converted: null,
  person: {
    avatar_url: "",
    email: null,
    id,
    is_deleted: false,
    is_placeholder: false,
    name: id,
  },
})

describe("compactBalance", () => {
  it("keeps signed originals in order and the server estimate", () => {
    const estimate = converted("CAD", 26500)
    const result = compactBalance(
      [bal("CAD", 42000), bal("USD", 0), bal("EUR", -10000)],
      estimate
    )
    expect(result.direction).toBe("mixed")
    expect(result.owed).toEqual([bal("CAD", 42000)])
    expect(result.owe).toEqual([bal("EUR", -10000)])
    expect(result.estimate).toEqual(estimate)

    const zero = compactBalance(
      [bal("CAD", 15500), bal("EUR", -10000)],
      converted("CAD", 0)
    )
    expect(zero.direction).toBe("mixed")
    expect(zero.estimate).toEqual(converted("CAD", 0))
  })

  it("hides exact same-currency estimates and handles missing rates", () => {
    const exact = compactBalance([bal("CAD", 42000)], converted("CAD", 42000))
    expect(exact.direction).toBe("owed")
    expect(exact.owed).toEqual([bal("CAD", 42000)])
    expect(exact.owe).toEqual([])
    expect(exact.estimate).toBeNull()
    expect(
      compactBalance([bal("EUR", -10000)], converted("CAD", -15500)).estimate
    ).toEqual(converted("CAD", -15500))
    expect(
      compactBalance([bal("CAD", 42000), bal("EUR", -10000)], null).estimate
    ).toBeNull()
    expect(compactBalance([bal("CAD", 0)], converted("CAD", 0))).toEqual({
      direction: "settled",
      estimate: null,
      owe: [],
      owed: [],
    })
  })
})

describe("commonRatesDate", () => {
  it("returns the sole or unique most frequent valid date", () => {
    expect(
      commonRatesDate([
        converted("CAD", 26500),
        null,
        undefined,
        converted("USD", 200),
      ])
    ).toBe("2026-12-20")
    expect(
      commonRatesDate([
        converted("CAD", 26500, "2026-12-20"),
        converted("EUR", 100, "2026-12-19"),
        converted("USD", 200, "2026-12-20"),
      ])
    ).toBe("2026-12-20")
    expect(
      commonRatesDate([
        converted("CAD", 26500, " "),
        converted("USD", 200, "2026-12-19"),
      ])
    ).toBe("2026-12-19")
    expect(commonRatesDate([null])).toBeNull()
  })

  it("returns null when the most frequent valid dates tie", () => {
    expect(
      commonRatesDate([
        converted("CAD", 26500, "2026-12-20"),
        converted("USD", 200, "2026-12-19"),
      ])
    ).toBeNull()
    expect(
      commonRatesDate([
        converted("CAD", 26500, "2026-12-20"),
        converted("USD", 200, "2026-12-19"),
        converted("EUR", 100, "2026-12-20"),
        converted("GBP", 100, "2026-12-19"),
      ])
    ).toBeNull()
  })
})

describe("compactSectionTitle", () => {
  it("maps every direction to the shared web labels", () => {
    expect(compactSectionTitle("owed")).toBe("They owe you")
    expect(compactSectionTitle("owe")).toBe("You owe")
    expect(compactSectionTitle("mixed")).toBe("Mixed balances")
    expect(compactSectionTitle("settled")).toBe("Settled")
  })
})

describe("homeBalanceSections", () => {
  it("groups mixed, owed and owe people in order without settled rows", () => {
    const maya = homePerson("maya", [bal("CAD", 42000), bal("EUR", -10000)])
    const alex = homePerson("alex", [bal("CAD", 570000), bal("EUR", 20000)])
    const jordan = homePerson("jordan", [bal("CAD", 12500), bal("EUR", -20000)])
    const jamie = homePerson("jamie", [bal("CAD", 0)])
    const sam = homePerson("sam", [bal("CAD", -9000)])

    const sections = homeBalanceSections([maya, alex, jordan, jamie, sam])
    expect(
      sections.map((section) => ({
        direction: section.direction,
        ids: section.people.map((entry) => entry.person.id),
      }))
    ).toEqual([
      { direction: "mixed", ids: ["maya", "jordan"] },
      { direction: "owed", ids: ["alex"] },
      { direction: "owe", ids: ["sam"] },
    ])
  })
})
