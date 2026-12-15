import { describe, expect, it } from "vitest"
import {
  simplifyChangeCount,
  simplifyChangeLine,
  simplifyToggleLabel,
} from "./simplify-debts"

const debt = (from: string, to: string, amount: number, currency = "USD") => ({
  amount_minor: amount,
  currency,
  from: { id: from },
  to: { id: to },
})

describe("simplifyChangeCount", () => {
  it("counts debts present in only one result", () => {
    const current = [debt("a", "b", 100), debt("b", "c", 50)]
    const other = [debt("a", "c", 150)]
    expect(simplifyChangeCount(current, other)).toBe(3)
  })

  it("counts a debt whose amount changed once", () => {
    expect(
      simplifyChangeCount([debt("a", "b", 100)], [debt("a", "b", 80)])
    ).toBe(1)
  })

  it("is zero when both results agree", () => {
    expect(
      simplifyChangeCount([debt("a", "b", 100)], [debt("a", "b", 100)])
    ).toBe(0)
    expect(simplifyChangeCount(null, [])).toBe(0)
  })

  it("counts a reversed pair once, by signed amount", () => {
    expect(
      simplifyChangeCount([debt("a", "b", 100)], [debt("b", "a", 100)])
    ).toBe(1)
    expect(
      simplifyChangeCount([debt("a", "b", 100)], [debt("a", "b", 100)])
    ).toBe(0)
  })

  it("keeps currencies apart", () => {
    expect(
      simplifyChangeCount(
        [debt("a", "b", 100, "EUR")],
        [debt("a", "b", 100, "USD")]
      )
    ).toBe(2)
  })
})

describe("simplifyChangeLine", () => {
  it("words the count for the settings card", () => {
    expect(simplifyChangeLine(0)).toBe("No balances change.")
    expect(simplifyChangeLine(1)).toBe("Changes 1 balance.")
    expect(simplifyChangeLine(3)).toBe("Changes 3 balances.")
  })
})

describe("simplifyToggleLabel", () => {
  it("names the setting the preview would apply", () => {
    expect(simplifyToggleLabel(false)).toBe("Simplify debts")
    expect(simplifyToggleLabel(true)).toBe("Keep every pair")
  })
})
