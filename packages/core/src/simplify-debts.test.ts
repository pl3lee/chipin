import { describe, expect, it } from "vitest"

import {
  type SimplifyRead,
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
    expect(simplifyChangeLine(0)).toBe("No suggested payments change.")
    expect(simplifyChangeLine(1)).toBe("Changes 1 suggested payment.")
    expect(simplifyChangeLine(3)).toBe("Changes 3 suggested payments.")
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

const read = (
  data: Balances | null,
  overrides: Partial<SimplifyRead<ReturnType<typeof debt>>> = {}
) => ({
  balances: data,
  failed: false,
  fetching: false,
  pending: false,
  retry: () => {},
  ...overrides,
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
        alternate: read(alternate),
        current: read(current),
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
        alternate: read(null, { pending: true }),
        current: read(current),
        savedMode: false,
      })
    ).toEqual({ state: "loading" })
  })

  it("is failed when a read has settled with no data", () => {
    const preview = simplifyPreview({
      alternate: read(alternate),
      current: read(null),
      savedMode: false,
    })
    expect(preview.state).toBe("failed")
  })

  it("is failed after a failed refetch even with cached data, retrying only that read", () => {
    let currentRetries = 0
    let alternateRetries = 0
    const preview = simplifyPreview({
      alternate: read(alternate, {
        retry: () => {
          alternateRetries += 1
        },
      }),
      current: read(current, {
        failed: true,
        retry: () => {
          currentRetries += 1
        },
      }),
      savedMode: false,
    })
    expect(preview.state).toBe("failed")
    if (preview.state === "failed") {
      expect(preview.retrying).toBe(false)
      preview.retry()
    }
    expect(currentRetries).toBe(1)
    expect(alternateRetries).toBe(0)
  })

  it("reports retrying while the failed read refetches", () => {
    const preview = simplifyPreview({
      alternate: read(alternate),
      current: read(current, { failed: true, fetching: true }),
      savedMode: false,
    })
    expect(preview).toMatchObject({ retrying: true, state: "failed" })
  })

  it("is failed, not loading, on a settled mode mismatch, retrying the mismatched read", () => {
    let currentRetries = 0
    let alternateRetries = 0
    const preview = simplifyPreview({
      alternate: read(
        { ...alternate, simplified: false },
        {
          retry: () => {
            alternateRetries += 1
          },
        }
      ),
      current: read(current, {
        retry: () => {
          currentRetries += 1
        },
      }),
      savedMode: false,
    })
    expect(preview.state).toBe("failed")
    if (preview.state === "failed") {
      preview.retry()
    }
    expect(alternateRetries).toBe(1)
    expect(currentRetries).toBe(0)
  })

  it("is loading while a mismatched read is still fetching", () => {
    expect(
      simplifyPreview({
        alternate: read(
          { ...alternate, simplified: false },
          { fetching: true }
        ),
        current: read(current),
        savedMode: false,
      })
    ).toEqual({ state: "loading" })
  })

  it("is failed when the current read answers the wrong mode", () => {
    const preview = simplifyPreview({
      alternate: read(alternate),
      current: read({ ...current, simplified: true }),
      savedMode: false,
    })
    expect(preview.state).toBe("failed")
  })
})
