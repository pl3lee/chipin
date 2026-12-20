import { describe, expect, it, vi } from "vitest"

import {
  conversionScopeParams,
  conversionTitle,
  convertedAtRates,
  convertedOnLabel,
  expenseConvertedAmount,
  ratesDateLabel,
  refreshConversionRecovery,
} from "./conversion"

describe("ratesDateLabel", () => {
  it("writes the quote date the way the copy reads", () => {
    expect(ratesDateLabel("2026-11-27")).toBe("27 Nov 2026")
  })

  it("passes through a value it cannot parse", () => {
    expect(ratesDateLabel("today")).toBe("today")
  })

  it("labels an approximate figure with the rates it used", () => {
    expect(convertedAtRates("2026-11-27")).toBe(
      "Converted at rates of 27 Nov 2026"
    )
  })
})

describe("convertedOnLabel", () => {
  it("shows the day the viewer was in, not the UTC day", () => {
    expect(
      convertedOnLabel("2026-12-07T04:00:00Z", "America/Los_Angeles")
    ).toBe("6 Dec 2026")
    expect(convertedOnLabel("2026-12-07T04:00:00Z", "UTC")).toBe("7 Dec 2026")
  })
})

describe("conversion copy", () => {
  it("names the target currency in the row", () => {
    expect(conversionTitle("CAD")).toBe("Converted to CAD")
  })

  it("asks the preview for the scope the dialog was opened on", () => {
    expect(
      conversionScopeParams({ groupId: "g1", name: "Trip" }, "CAD")
    ).toEqual({ currency: "CAD", group_id: "g1" })
    expect(
      conversionScopeParams({ name: "Alex Chen", personId: "p1" }, "CAD")
    ).toEqual({ currency: "CAD", person_id: "p1" })
  })
})

describe("expenseConvertedAmount", () => {
  it("uses an expense's total, which is what a row shows", () => {
    expect(
      expenseConvertedAmount({
        currency: "CAD",
        my_effect_minor: 2105,
        my_share_minor: 2105,
        rates_date: "2026-11-27",
        total_minor: 4210,
      })
    ).toEqual({ amountMinor: 4210, currency: "CAD", ratesDate: "2026-11-27" })
    expect(expenseConvertedAmount(undefined)).toBeNull()
  })
})

describe("conversion recovery after checking the ledger", () => {
  it("refreshes the balances before requesting a new preview", async () => {
    const calls: string[] = []
    const refreshBalances = async () => {
      calls.push("balances")
      return [{ amount_minor: 100, currency: "CAD" }]
    }
    const refreshPreview = async () => {
      calls.push("preview")
      return true
    }

    await expect(
      refreshConversionRecovery("USD", refreshBalances, refreshPreview)
    ).resolves.toBe("refreshed")
    expect(calls).toEqual(["balances", "preview"])
  })

  it("skips preview when the balance settled or is already in the target", async () => {
    const refreshPreview = vi.fn(async () => true)
    for (const balances of [[], [{ amount_minor: 100, currency: "USD" }]]) {
      await expect(
        refreshConversionRecovery("USD", async () => balances, refreshPreview)
      ).resolves.toBe("nothing-to-convert")
    }
    expect(refreshPreview).not.toHaveBeenCalled()
  })

  it("allows a target change after refreshed balances and a missing quote", async () => {
    await expect(
      refreshConversionRecovery(
        "USD",
        async () => [{ amount_minor: 100, currency: "CAD" }],
        async () => "missing-rate" as const
      )
    ).resolves.toBe("missing-rate")
  })

  it("keeps recovery gated if balances or preview cannot be refreshed", async () => {
    const refreshPreview = vi.fn(async () => false)
    await expect(
      refreshConversionRecovery("USD", async () => null, refreshPreview)
    ).resolves.toBe("failed")
    expect(refreshPreview).not.toHaveBeenCalled()
    await expect(
      refreshConversionRecovery(
        "USD",
        async () => [{ amount_minor: 100, currency: "CAD" }],
        refreshPreview
      )
    ).resolves.toBe("failed")
  })
})

describe("conversion preview rate rejection", () => {
  it("allows the temporary rate outcome only after balances have been refreshed", async () => {
    const preview = vi.fn(async () => "rates-unavailable" as const)
    await expect(
      refreshConversionRecovery("USD", async () => null, preview)
    ).resolves.toBe("failed")
    expect(preview).not.toHaveBeenCalled()
    await expect(
      refreshConversionRecovery(
        "USD",
        async () => [{ amount_minor: 100, currency: "CAD" }],
        preview
      )
    ).resolves.toBe("rates-unavailable")
  })
})
