import { describe, expect, it } from "vitest"

import type {
  ConvertedExpense,
  Expense,
  LegBody,
  MoneyBody,
  Person,
} from "@/generated/api/model"

import {
  approximateMoney,
  approximateMoneyLabel,
  conversionSourceText,
  conversionTitle,
  convertedExpenseLine,
  expenseConvertedAmount,
  formatRatesDate,
  ratesNote,
  ratesSentence,
  shouldOfferConversion,
} from "./conversion"

const person = (id: string, name: string): Person => ({
  avatar_url: "",
  email: null,
  id,
  is_deleted: false,
  is_placeholder: false,
  name,
})

const balance = (currency: string, amountMinor: number): MoneyBody => ({
  amount_minor: amountMinor,
  currency,
})

const expense = (overrides: Partial<Expense>): Expense => ({
  category: "dining",
  comment_count: 0,
  conversion_id: null,
  created_at: "2026-11-20T10:00:00Z",
  created_by: person("p1", "Sam"),
  currency: "EUR",
  date: "2026-11-20",
  deleted_at: null,
  description: "Dinner",
  extras_minor: 0,
  group_id: null,
  group_name: "",
  id: "e1",
  items: [],
  kind: "expense",
  my_effect_minor: 0,
  notes: "",
  payers: [],
  rates_date: null,
  receipt_url: null,
  recurring_schedule_id: null,
  repeat: "none",
  shares: [],
  split_method: "equal",
  total_minor: 8400,
  updated_at: "2026-11-20T10:00:00Z",
  updated_by: person("p1", "Sam"),
  ...overrides,
})

const leg = (from: MoneyBody[], to: MoneyBody): LegBody => ({
  from,
  person: person("p2", "Alex Chen"),
  to: { amount_minor: to.amount_minor, currency: to.currency },
})

describe("formatRatesDate", () => {
  it("writes a rates date the way a sentence reads", () => {
    expect(formatRatesDate("2026-11-27")).toBe("November 27, 2026")
    expect(ratesSentence("2026-11-27")).toBe(
      "Converted at rates of November 27, 2026"
    )
  })

  it("shows the rates note for a conversion", () => {
    expect(ratesNote("CAD", "2026-11-27")).toBe(
      "Rates of November 27, 2026. Balances in other currencies become CAD."
    )
  })

  it("keeps a value it cannot parse", () => {
    expect(formatRatesDate("soon")).toBe("soon")
  })
})

describe("approximateMoney", () => {
  it("marks the amount approximate and keeps the currency symbol", () => {
    expect(approximateMoney(12345, "CAD")).toBe("≈ CA$123.45")
    expect(approximateMoney(-29860, "USD")).toBe("≈ -$298.60")
  })
})

describe("approximateMoneyLabel", () => {
  it("speaks the amount and the date of its rates", () => {
    expect(approximateMoneyLabel(-29860, "USD", "2026-11-27")).toBe(
      "≈ -$298.60. Converted at rates of November 27, 2026"
    )
  })
})

describe("shouldOfferConversion", () => {
  it("offers a conversion when a balance sits in another currency", () => {
    expect(shouldOfferConversion([balance("EUR", 14773)], "USD")).toBe(true)
    expect(
      shouldOfferConversion([balance("usd", 0), balance("EUR", -500)], "USD")
    ).toBe(true)
  })

  it("stays quiet when every balance is already the target currency", () => {
    expect(shouldOfferConversion([balance("USD", 68031)], "USD")).toBe(false)
    expect(shouldOfferConversion([balance("USD", 0)], "USD")).toBe(false)
  })

  it("stays quiet with nothing to convert", () => {
    expect(shouldOfferConversion([], "CAD")).toBe(false)
    expect(shouldOfferConversion(null, "CAD")).toBe(false)
  })
})

describe("conversionSourceText", () => {
  it("lists every converted currency and signs each amount", () => {
    expect(
      conversionSourceText(
        leg(
          [balance("USD", -78031), balance("EUR", 14773)],
          balance("CAD", -86518)
        )
      )
    ).toBe("-$780.31 · €147.73")
  })

  it("is empty when nothing moved", () => {
    expect(conversionSourceText(leg([], balance("CAD", 0)))).toBe("")
  })
})

describe("expenseConvertedAmount", () => {
  // €90.00 paid at 1.5: the row shows "You lent €60.00", so it converts €60.00.
  const paidNinetyOwesThirty: ConvertedExpense = {
    currency: "CAD",
    my_effect_minor: 9000,
    my_share_minor: 4500,
    rates_date: "2026-11-27",
    total_minor: 13500,
  }

  it("converts the effect the row shows, not my share", () => {
    expect(
      expenseConvertedAmount(
        expense({
          converted: paidNinetyOwesThirty,
          my_effect_minor: 6000,
          total_minor: 9000,
        })
      )
    ).toEqual({
      amountMinor: 9000,
      currency: "CAD",
      ratesDate: "2026-11-27",
    })
  })

  it("converts the whole bill when I paid it all for someone else", () => {
    expect(
      expenseConvertedAmount(
        expense({
          converted: {
            ...paidNinetyOwesThirty,
            my_effect_minor: 13500,
            my_share_minor: 0,
          },
          my_effect_minor: 9000,
          total_minor: 9000,
        })
      )
    ).toEqual({
      amountMinor: 13500,
      currency: "CAD",
      ratesDate: "2026-11-27",
    })
  })

  it("keeps the row's label in charge of the sign", () => {
    expect(
      expenseConvertedAmount(
        expense({
          converted: {
            ...paidNinetyOwesThirty,
            my_effect_minor: -4500,
            my_share_minor: 4500,
          },
          my_effect_minor: -3000,
          total_minor: 9000,
        })
      )
    ).toEqual({
      amountMinor: 4500,
      currency: "CAD",
      ratesDate: "2026-11-27",
    })
  })

  it("uses the total when the row reports the total", () => {
    expect(
      expenseConvertedAmount(
        expense({
          converted: { ...paidNinetyOwesThirty, my_effect_minor: 0 },
          my_effect_minor: 0,
        })
      )
    ).toEqual({
      amountMinor: 13500,
      currency: "CAD",
      ratesDate: "2026-11-27",
    })
  })

  it("carries the rates date for a foreign payment", () => {
    expect(
      expenseConvertedAmount(
        expense({
          converted: paidNinetyOwesThirty,
          kind: "payment",
          my_effect_minor: 0,
          total_minor: 9000,
        })
      )
    ).toEqual({
      amountMinor: 13500,
      currency: "CAD",
      ratesDate: "2026-11-27",
    })
  })

  it("shows nothing without conversion or for a conversion row", () => {
    expect(expenseConvertedAmount(expense({}))).toBeNull()
    expect(
      expenseConvertedAmount(
        expense({
          converted: paidNinetyOwesThirty,
          conversion_id: "c1",
          kind: "conversion",
        })
      )
    ).toBeNull()
  })
})

describe("convertedExpenseLine", () => {
  it("reports the converted total and my converted share", () => {
    expect(
      convertedExpenseLine({
        currency: "CAD",
        my_effect_minor: 4379,
        my_share_minor: 4021,
        rates_date: "2026-11-27",
        total_minor: 8400,
      })
    ).toBe(
      "≈ CA$84.00 total · your share ≈ CA$40.21 · rates of November 27, 2026"
    )
  })
})

describe("conversionTitle", () => {
  it("names the target currency", () => {
    expect(conversionTitle("CAD")).toBe("Converted to CAD")
  })
})
