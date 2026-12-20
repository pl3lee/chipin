import type {
  ConvertedExpense,
  Expense,
  Person,
} from "@chipin/core/generated/model"
import { describe, expect, it, vi } from "vitest"
import { ApiError } from "@/api/api-error"

import {
  approximateMoney,
  approximateMoneyLabel,
  conversionTitle,
  conversionWriteOutcome,
  convertedExpenseLine,
  createConversionSessionTracker,
  expenseConvertedAmount,
  formatRatesDate,
  ratesSentence,
  refreshConversionPreview,
} from "./conversion"

const person = (id: string, name: string): Person => ({
  avatar_url: "",
  email: null,
  id,
  is_deleted: false,
  is_placeholder: false,
  name,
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

describe("formatRatesDate", () => {
  it("writes a rates date the way a sentence reads", () => {
    expect(formatRatesDate("2026-11-27")).toBe("November 27, 2026")
    expect(ratesSentence("2026-11-27")).toBe(
      "Converted at rates of November 27, 2026"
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

describe("conversionWriteOutcome", () => {
  const responseError = (status: number, data: unknown = null) =>
    new ApiError({ data, headers: new Headers(), status, statusText: "" })

  it("recognizes the mutator's no-server rejection before submission", () => {
    expect(conversionWriteOutcome(responseError(0))).toBe("unsaved")
  })

  it("passes a structured rates rejection to the shared classifier", () => {
    expect(
      conversionWriteOutcome(
        responseError(503, {
          key: "rates_unavailable",
          status: 503,
        })
      )
    ).toBe("unsaved")
  })

  it("keeps a transport exception unknown", () => {
    expect(
      conversionWriteOutcome(new TypeError("Network request failed"))
    ).toBe("unknown")
  })
})

describe("refreshConversionPreview", () => {
  it("loads the scope balances before requesting a fresh preview", async () => {
    const calls: string[] = []
    await refreshConversionPreview(
      "USD",
      async () => {
        calls.push("balances")
        return [{ amount_minor: 100, currency: "EUR" }]
      },
      async () => {
        calls.push("preview")
      }
    )
    expect(calls).toEqual(["balances", "preview"])
  })

  it("skips the preview for settled and already converted scopes", async () => {
    const preview = vi.fn()
    await refreshConversionPreview("USD", async () => [], preview)
    await refreshConversionPreview(
      "USD",
      async () => [{ amount_minor: 100, currency: "USD" }],
      preview
    )
    expect(preview).not.toHaveBeenCalled()
  })

  it("propagates either read failure to keep recovery gated", async () => {
    const unavailable = new Error("Unavailable")
    const loadBalances = async () => [{ amount_minor: 100, currency: "EUR" }]
    const preview = vi.fn().mockRejectedValue(unavailable)
    await expect(
      refreshConversionPreview(
        "USD",
        () => Promise.reject(unavailable),
        preview
      )
    ).rejects.toBe(unavailable)
    expect(preview).not.toHaveBeenCalled()
    await expect(
      refreshConversionPreview("USD", loadBalances, preview)
    ).rejects.toBe(unavailable)
    expect(preview).toHaveBeenCalledOnce()
  })
})

describe("conversion session boundary", () => {
  it("keeps a queued action invalid after logout and the same credentials return", () => {
    const signedIn = {
      origin: "https://example.test",
      token: "token",
      phase: "ready",
    }
    const tracker = createConversionSessionTracker(signedIn)
    const owner = tracker.current()
    expect(tracker.update({ ...signedIn })).toBe(owner)
    tracker.update({ ...signedIn, token: null, phase: "needs-sign-in" })
    expect(tracker.update(signedIn)).not.toBe(owner)
    expect(tracker.current()).not.toBe(owner)
  })

  it("changes ownership on account and server changes", () => {
    const signedIn = {
      origin: "https://example.test",
      token: "one",
      phase: "ready",
    }
    const tracker = createConversionSessionTracker(signedIn)
    const owner = tracker.current()
    const second = tracker.update({ ...signedIn, token: "two" })
    expect(second).not.toBe(owner)
    expect(
      tracker.update({
        ...signedIn,
        token: "two",
        origin: "https://other.test",
      })
    ).not.toBe(second)
  })
})

describe("alternate target after ledger acknowledgement", () => {
  const unavailable = new ApiError({
    data: { key: "invalid_currency" },
    headers: new Headers(),
    status: 422,
    statusText: "",
  })
  const loadBalances = async () => [{ amount_minor: 100, currency: "EUR" }]

  it("offers another target after a fresh balance read and missing preview rate", async () => {
    await expect(
      refreshConversionPreview(
        "USD",
        loadBalances,
        () => Promise.reject(unavailable),
        true
      )
    ).resolves.toBe("target-unavailable")
  })

  it("keeps a failed balance read or malformed preview response gated", async () => {
    const preview = vi.fn()
    await expect(
      refreshConversionPreview(
        "USD",
        () => Promise.reject(unavailable),
        preview,
        true
      )
    ).rejects.toBe(unavailable)
    expect(preview).not.toHaveBeenCalled()
    const malformed = new ApiError({
      data: { key: "invalid_currency", status: 503 },
      headers: new Headers(),
      status: 422,
      statusText: "",
    })
    await expect(
      refreshConversionPreview(
        "USD",
        loadBalances,
        () => Promise.reject(malformed),
        true
      )
    ).rejects.toBe(malformed)
  })
})

describe("temporary conversion preview outage after acknowledgement", () => {
  const outage = new ApiError({
    data: { key: "rates_unavailable", status: 503 },
    headers: new Headers(),
    status: 503,
    statusText: "",
  })
  const freshBalances = async () => [{ amount_minor: 100, currency: "EUR" }]
  const failedPreview = () => Promise.reject(outage)

  it("offers a different target only after fresh balances and a structured 503 preview", async () => {
    await expect(
      refreshConversionPreview("TWD", freshBalances, failedPreview, true)
    ).resolves.toBe("rates-unavailable")
    await expect(
      refreshConversionPreview("TWD", freshBalances, failedPreview)
    ).rejects.toBe(outage)
  })

  it("keeps recovery gated on a failed balance read or mismatched preview error", async () => {
    const preview = vi.fn()
    await expect(
      refreshConversionPreview("TWD", failedPreview, preview, true)
    ).rejects.toBe(outage)
    expect(preview).not.toHaveBeenCalled()

    const gatewayError = new ApiError({
      data: { key: "rates_unavailable", status: 502 },
      headers: new Headers(),
      status: 503,
      statusText: "",
    })
    await expect(
      refreshConversionPreview(
        "TWD",
        freshBalances,
        () => Promise.reject(gatewayError),
        true
      )
    ).rejects.toBe(gatewayError)
  })
})
