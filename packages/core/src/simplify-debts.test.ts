import { describe, expect, it } from "vitest"

import type { SectionState } from "./section-error"
import {
  simplifyChangeCount,
  simplifyChangeLine,
  simplifyPreview,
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

type Balances = {
  debts: ReturnType<typeof debt>[]
  simplified: boolean
}

const ready = (data: Balances): SectionState<Balances> => ({
  data,
  state: "ready",
})

describe("simplifyPreview", () => {
  const current: Balances = {
    debts: [debt("a", "b", 100), debt("b", "c", 50)],
    simplified: false,
  }
  const alternate: Balances = {
    debts: [debt("a", "c", 150)],
    simplified: true,
  }

  it("is ready with count, debts and target mode when both modes match", () => {
    expect(
      simplifyPreview({
        alternate: ready(alternate),
        current: ready(current),
        savedMode: false,
      })
    ).toEqual({
      count: 3,
      debts: alternate.debts,
      state: "ready",
      targetMode: true,
    })
  })

  it("is loading while either read is pending", () => {
    expect(
      simplifyPreview({
        alternate: { state: "loading" },
        current: ready(current),
        savedMode: false,
      })
    ).toEqual({ state: "loading" })
  })

  it("is failed when either read failed", () => {
    expect(
      simplifyPreview({
        alternate: ready(alternate),
        current: { retry: () => {}, retrying: false, state: "failed" },
        savedMode: false,
      })
    ).toEqual({ state: "failed" })
  })

  it("is loading while a ready response answers a different mode", () => {
    expect(
      simplifyPreview({
        alternate: ready({ ...alternate, simplified: false }),
        current: ready(current),
        savedMode: false,
      })
    ).toEqual({ state: "loading" })
    expect(
      simplifyPreview({
        alternate: ready(alternate),
        current: ready({ ...current, simplified: true }),
        savedMode: false,
      })
    ).toEqual({ state: "loading" })
  })
})
