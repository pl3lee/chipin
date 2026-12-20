import { describe, expect, it } from "vitest"

import {
  balancesAlreadyInCurrency,
  type ConversionLegAmount,
  type ConversionLegScope,
  canConvertBalances,
  conversionActivityLine,
  conversionAlreadyInCurrencyNotice,
  conversionDirectionLabels,
  conversionHeading,
  conversionLegText,
  conversionPreviewRateFailure,
  conversionRateLine,
  conversionRateText,
  conversionToastMessage,
  conversionUndoDescription,
  debtBalances,
  isDefiniteConversionRejection,
  visibleConversionLegs,
} from "./conversion"
import type {
  ConversionMoney,
  LegBody,
  MoneyBody,
  Person,
} from "./generated/model"

const meId = "me"
const group: ConversionLegScope = { kind: "group" }
const directWithZoe: ConversionLegScope = {
  friendName: "Zoe",
  kind: "direct",
}

const person = (id: string, name: string): Person => ({
  avatar_url: "",
  email: null,
  id,
  is_deleted: false,
  is_placeholder: false,
  name,
})

const money = (currency: string, amountMinor: number): ConversionMoney => ({
  amount_minor: amountMinor,
  currency,
})

const balance = (currency: string, amountMinor: number): MoneyBody => ({
  amount_minor: amountMinor,
  currency,
})

const leg = (
  legPerson: Person,
  from: ConversionMoney[],
  to: ConversionMoney
): LegBody => ({ from, person: legPerson, to })

const me = person(meId, "Me Myself")
const zoe = person("zoe", "Zoe")

const amount = (
  currency: string,
  amountMinor: number,
  direction: ConversionLegAmount["direction"]
): ConversionLegAmount => ({
  amountMinor,
  currency,
  direction,
})

describe("conversionLegText", () => {
  it("writes my leg in a group as card parts", () => {
    expect(
      conversionLegText(
        leg(me, [money("EUR", -2000)], money("USD", -2500)),
        meId,
        group
      )
    ).toEqual({
      after: amount("USD", 2500, "owe"),
      explanation: "You will owe in US dollars instead of euros.",
      now: [amount("EUR", 2000, "owe")],
      title: "You owe",
    })
    expect(
      conversionLegText(
        leg(me, [money("EUR", 2000)], money("USD", 2500)),
        meId,
        group
      )
    ).toEqual({
      after: amount("USD", 2500, "owed"),
      explanation: "You will be owed in US dollars instead of euros.",
      now: [amount("EUR", 2000, "owed")],
      title: "You are owed",
    })
  })

  it("writes another person's leg in a group without naming who they owe", () => {
    expect(
      conversionLegText(
        leg(zoe, [money("EUR", -2000)], money("USD", -2500)),
        meId,
        group
      )
    ).toEqual({
      after: amount("USD", 2500, "owe"),
      explanation: "Zoe will owe in US dollars instead of euros.",
      now: [amount("EUR", 2000, "owe")],
      title: "Zoe owes",
    })
    expect(
      conversionLegText(
        leg(zoe, [money("EUR", 2000)], money("USD", 2500)),
        meId,
        group
      )
    ).toEqual({
      after: amount("USD", 2500, "owed"),
      explanation: "Zoe will be owed in US dollars instead of euros.",
      now: [amount("EUR", 2000, "owed")],
      title: "Zoe is owed",
    })
  })

  it("names both people on a direct leg", () => {
    expect(
      conversionLegText(
        leg(me, [money("EUR", -2000)], money("USD", -2500)),
        meId,
        directWithZoe
      )
    ).toMatchObject({
      explanation: "You will owe Zoe in US dollars instead of euros.",
      title: "You owe Zoe",
    })
    expect(
      conversionLegText(
        leg(me, [money("EUR", 2000)], money("USD", 2500)),
        meId,
        directWithZoe
      )
    ).toMatchObject({
      explanation: "Zoe will owe you in US dollars instead of euros.",
      title: "Zoe owes you",
    })
    expect(
      conversionLegText(
        leg(zoe, [money("EUR", -2000)], money("USD", -2500)),
        meId,
        directWithZoe
      )
    ).toMatchObject({
      explanation: "Zoe will owe you in US dollars instead of euros.",
      title: "Zoe owes you",
    })
    expect(
      conversionLegText(
        leg(zoe, [money("EUR", 2000)], money("USD", 2500)),
        meId,
        directWithZoe
      )
    ).toMatchObject({
      explanation: "You will owe Zoe in US dollars instead of euros.",
      title: "You owe Zoe",
    })
  })

  it("lists every converted currency on its own now part", () => {
    expect(
      conversionLegText(
        leg(me, [money("EUR", -2000), money("CAD", 1000)], money("USD", -1500)),
        meId,
        group
      )
    ).toEqual({
      after: amount("USD", 1500, "owe"),
      explanation:
        "Your balances in euros and Canadian dollars become one balance in US dollars.",
      now: [amount("EUR", 2000, "owe"), amount("CAD", 1000, "owed")],
      title: "You owe",
    })
  })

  it("lists an existing target balance last in now and says only when it is already held", () => {
    expect(
      conversionLegText(
        leg(
          me,
          [money("EUR", -2000), money("USD", -78031)],
          money("USD", -82031)
        ),
        meId,
        group
      )
    ).toEqual({
      after: amount("USD", 82031, "owe"),
      explanation: "You will owe in US dollars only.",
      now: [amount("EUR", 2000, "owe"), amount("USD", 78031, "owe")],
      title: "You owe",
    })
  })

  it("says only for the other directions and names in the direct phrasing", () => {
    const holdings = [money("CAD", -5000), money("USD", 9000)]
    expect(
      conversionLegText(leg(me, holdings, money("USD", 5000)), meId, group)
        .explanation
    ).toBe(
      "Your balances in Canadian dollars become one balance in US dollars."
    )
    expect(
      conversionLegText(
        leg(
          zoe,
          [money("CAD", -5000), money("USD", -9000)],
          money("USD", -14000)
        ),
        meId,
        group
      ).explanation
    ).toBe("Zoe will owe in US dollars only.")
    expect(
      conversionLegText(
        leg(zoe, [money("CAD", 5000), money("USD", 9000)], money("USD", 14000)),
        meId,
        group
      ).explanation
    ).toBe("Zoe will be owed in US dollars only.")
    expect(
      conversionLegText(
        leg(
          me,
          [money("CAD", -5000), money("USD", -9000)],
          money("USD", -14000)
        ),
        meId,
        directWithZoe
      ).explanation
    ).toBe("You will owe Zoe in US dollars only.")
    expect(
      conversionLegText(
        leg(zoe, [money("CAD", -5000), money("USD", -9000)], money("USD", 0)),
        meId,
        group
      ).explanation
    ).toBe("Zoe will be settled up in US dollars only.")
  })

  it("titles from the net result and labels each now part in words", () => {
    const mixed = conversionLegText(
      leg(me, [money("CAD", -5000), money("USD", 9000)], money("USD", 5000)),
      meId,
      group
    )
    expect(mixed.title).toBe("You are owed")
    expect(
      mixed.now.map((part) => conversionDirectionLabels[part.direction])
    ).toEqual(["owe", "owed"])
    expect(mixed.explanation).toBe(
      "Your balances in Canadian dollars become one balance in US dollars."
    )
    const directMixed = conversionLegText(
      leg(me, [money("CAD", -5000), money("USD", 9000)], money("USD", 5000)),
      meId,
      directWithZoe
    )
    expect(directMixed.explanation).toBe(
      "Your balances with Zoe in Canadian dollars become one balance in US dollars."
    )
  })

  it("says settled up when the leg lands on zero", () => {
    const settled = conversionLegText(
      leg(zoe, [money("EUR", -1)], money("USD", 0)),
      meId,
      group
    )
    expect(settled.after).toEqual(amount("USD", 0, "settled"))
    expect(settled.explanation).toBe(
      "Zoe will be settled up in US dollars instead of euros."
    )
    expect(settled.title).toBe("Zoe is settled up")

    const mixedSettled = conversionLegText(
      leg(me, [money("CAD", -5000), money("USD", 9000)], money("USD", 0)),
      meId,
      group
    )
    expect(mixedSettled.title).toBe("You are settled up")
    expect(mixedSettled.explanation).toBe(
      "You will be settled up in US dollars only."
    )
  })
})

describe("conversionRateText", () => {
  it("writes one source currency against the target", () => {
    expect(conversionRateText("EUR", "USD", "1.2500")).toBe("1 EUR = 1.25 USD")
    expect(conversionRateText("CAD", "USD", "0.7350000001")).toBe(
      "1 CAD \u2248 0.735 USD"
    )
    expect(conversionRateText("GBP", "USD", "nope")).toBeNull()
    expect(conversionRateText("EUR", "USD", "0.0000004")).toBe(
      "1 EUR = 0.0000004 USD"
    )
    expect(conversionRateText("EUR", "USD", "114000")).toBe(
      "1 EUR = 114000 USD"
    )
    expect(conversionRateText("EUR", "USD", "1234567.891")).toBe(
      "1 EUR \u2248 1234568 USD"
    )
    expect(conversionRateText("EUR", "USD", "0.00000048123456789")).toBe(
      "1 EUR \u2248 0.000000481235 USD"
    )
    expect(conversionRateText("EUR", "USD", "1.3542")).toBe(
      "1 EUR = 1.3542 USD"
    )
  })
})

describe("conversion copy", () => {
  it("heads, footnotes and toasts by scope", () => {
    expect(conversionHeading(group, "USD")).toBe(
      "After converting, this group holds USD"
    )
    expect(conversionHeading(directWithZoe, "USD")).toBe(
      "After converting, your balance with Zoe is in USD"
    )
    expect(conversionActivityLine(group)).toBe(
      "The conversion is listed in the group's activity, and it can be undone there."
    )
    expect(conversionActivityLine(directWithZoe)).toBe(
      "The conversion is listed in your activity with Zoe, and it can be undone there."
    )
    expect(conversionToastMessage("USD")).toBe("Balances are in USD.")
  })
})

describe("visibleConversionLegs", () => {
  it("shows only my leg for a direct scope", () => {
    const mine = leg(me, [money("EUR", -2000)], money("USD", -2500))
    const hers = leg(zoe, [money("EUR", 2000)], money("USD", 2500))
    expect(visibleConversionLegs([mine, hers], meId, directWithZoe)).toEqual([
      mine,
    ])
    expect(visibleConversionLegs([mine, hers], meId, group)).toEqual([
      mine,
      hers,
    ])
    expect(visibleConversionLegs([mine, hers], "", directWithZoe)).toEqual([
      mine,
      hers,
    ])
  })

  it("falls back to the unnamed copy when the friend is not named", () => {
    const unnamed: ConversionLegScope = { friendName: "", kind: "direct" }
    expect(conversionHeading(unnamed, "USD")).toBe(
      "After converting, your balance is in USD"
    )
    expect(conversionActivityLine(unnamed)).toBe(
      "The conversion is listed in your activity, and it can be undone there."
    )
  })
})

describe("conversionRateLine", () => {
  it("joins the rate text with its own date", () => {
    expect(
      conversionRateLine(
        { currency: "CAD", date: "2026-01-15", rate: "0.8" },
        "USD"
      )
    ).toMatch(/^1 CAD = 0\.8 USD \u00b7 January 15, 2026/)
    expect(conversionRateLine({ currency: "CAD", rate: "0.8" }, "USD")).toBe(
      "1 CAD = 0.8 USD"
    )
    expect(
      conversionRateLine({ currency: "CAD", rate: "nope" }, "USD")
    ).toBeNull()
  })
})

describe("canConvertBalances", () => {
  it("is true when any balance is non-zero, in any currency", () => {
    expect(canConvertBalances([balance("USD", 100)])).toBe(true)
    expect(canConvertBalances([balance("USD", 0), balance("EUR", -500)])).toBe(
      true
    )
  })

  it("is false when every balance is zero or the list is empty", () => {
    expect(canConvertBalances([balance("USD", 0), balance("EUR", 0)])).toBe(
      false
    )
    expect(canConvertBalances([])).toBe(false)
    expect(canConvertBalances(null)).toBe(false)
    expect(canConvertBalances(undefined)).toBe(false)
  })
})

describe("balancesAlreadyInCurrency", () => {
  it("is true when every non-zero balance is in the currency, ignoring letter case and zero balances", () => {
    expect(balancesAlreadyInCurrency([balance("USD", 100)], "USD")).toBe(true)
    expect(balancesAlreadyInCurrency([balance("usd", 100)], "USD")).toBe(true)
    expect(
      balancesAlreadyInCurrency(
        [balance("Usd", -100), balance("EUR", 0)],
        "usd"
      )
    ).toBe(true)
  })

  it("is false when a non-zero balance sits in another currency", () => {
    expect(
      balancesAlreadyInCurrency(
        [balance("USD", 100), balance("EUR", 100)],
        "USD"
      )
    ).toBe(false)
    expect(balancesAlreadyInCurrency([balance("EUR", 100)], "USD")).toBe(false)
  })

  it("is false with no non-zero balance", () => {
    expect(balancesAlreadyInCurrency([], "USD")).toBe(false)
    expect(balancesAlreadyInCurrency([balance("USD", 0)], "USD")).toBe(false)
    expect(balancesAlreadyInCurrency(null, "USD")).toBe(false)
  })
})

describe("debtBalances", () => {
  it("turns a zero-net EUR debt cycle into balances that can convert to USD", () => {
    const a = person("a", "A")
    const b = person("b", "B")
    const c = person("c", "C")
    const list = debtBalances([
      { amount_minor: 1000, currency: "EUR", from: a, to: b },
      { amount_minor: 1000, currency: "EUR", from: b, to: c },
      { amount_minor: 1000, currency: "EUR", from: c, to: a },
    ])
    expect(canConvertBalances(list)).toBe(true)
    expect(balancesAlreadyInCurrency(list, "USD")).toBe(false)
  })
})

describe("conversionAlreadyInCurrencyNotice", () => {
  it("names the picked currency in its plural form", () => {
    expect(conversionAlreadyInCurrencyNotice("USD")).toBe(
      "These balances are already in US dollars. Pick another currency to convert them."
    )
    expect(conversionAlreadyInCurrencyNotice("eur")).toBe(
      "These balances are already in euros. Pick another currency to convert them."
    )
  })
})

describe("conversion write rejection", () => {
  it("requires a structured error for statuses known to reject before saving", () => {
    expect(
      isDefiniteConversionRejection(422, { key: "invalid_currency" })
    ).toBe(true)
    expect(isDefiniteConversionRejection(422, { key: " " })).toBe(false)
    expect(
      isDefiniteConversionRejection(422, {
        key: "invalid_currency",
        status: 500,
      })
    ).toBe(false)
    expect(isDefiniteConversionRejection(408, { key: "timeout" })).toBe(false)
  })

  it("distinguishes a confirmed rate rejection from an ambiguous outage", () => {
    expect(
      isDefiniteConversionRejection(503, {
        key: "rates_unavailable",
        status: 503,
      })
    ).toBe(true)
    expect(
      isDefiniteConversionRejection(503, { key: "rates_unavailable" })
    ).toBe(true)
    expect(
      isDefiniteConversionRejection(503, {
        key: "rates_unavailable",
        status: 422,
      })
    ).toBe(false)
    expect(isDefiniteConversionRejection(503, { key: "unavailable" })).toBe(
      false
    )
    expect(isDefiniteConversionRejection(503, "Service unavailable")).toBe(
      false
    )
    expect(
      isDefiniteConversionRejection(502, { key: "rates_unavailable" })
    ).toBe(false)
  })

  it("recognizes a structured temporary outage and keeps ambiguous errors blocked", () => {
    expect(
      conversionPreviewRateFailure(503, {
        key: "rates_unavailable",
        status: 503,
      })
    ).toBe("rates-unavailable")
    expect(conversionPreviewRateFailure(422, { key: "invalid_currency" })).toBe(
      "missing-rate"
    )
    expect(conversionPreviewRateFailure(503, "Service unavailable")).toBeNull()
    expect(
      conversionPreviewRateFailure(503, {
        key: "rates_unavailable",
        status: 502,
      })
    ).toBeNull()
    expect(conversionPreviewRateFailure(503, { key: "unavailable" })).toBeNull()
  })
})

describe("scoped conversion history", () => {
  it("names the scope in success and undo copy", () => {
    expect(conversionToastMessage("USD", directWithZoe)).toBe(
      "Direct balance with Zoe converted to USD."
    )
    expect(conversionToastMessage("USD", group)).toBe(
      "Group balances converted to USD."
    )
    expect(conversionUndoDescription(directWithZoe)).toContain(
      "your direct balance with Zoe"
    )
    expect(conversionUndoDescription(group)).toContain("this group")
  })

  it("identifies the group in conversion success and undo copy", () => {
    const named = { ...group, groupName: "  Maple Street  " }
    expect(conversionToastMessage("USD", named)).toBe(
      "Balances in Maple Street converted to USD."
    )
    expect(conversionUndoDescription(named)).toContain(
      "the balances in Maple Street"
    )
    expect(conversionToastMessage("USD", { ...group, groupName: " " })).toBe(
      "Group balances converted to USD."
    )
  })

  it("labels a historical leg with its recorded amounts", () => {
    const text = conversionLegText(
      leg(me, [money("CAD", 100)], money("USD", 80)),
      meId,
      directWithZoe,
      true
    )
    expect(text.title).toBe("Your balance")
    expect(text.explanation).toBe("Amounts recorded for this conversion.")
    expect(text.now[0]?.currency).toBe("CAD")
    expect(text.after.currency).toBe("USD")
  })
})
