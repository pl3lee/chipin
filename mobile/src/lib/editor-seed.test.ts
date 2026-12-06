import { describe, expect, it } from "vitest"

import { type SeedQueryState, seedReady } from "./editor-seed"

const state = (overrides: Partial<SeedQueryState> = {}): SeedQueryState => ({
  isInvalidated: false,
  status: "success",
  ...overrides,
})

describe("seedReady", () => {
  it("seeds at once from cached data a mutation left alone", () => {
    expect(seedReady(state(), false)).toBe(true)
    expect(seedReady(state(), true)).toBe(true)
  })

  it("waits while an invalidated query refetches", () => {
    expect(seedReady(state({ isInvalidated: true }), true)).toBe(false)
  })

  it("waits while an invalidated query has yet to start its refetch", () => {
    expect(seedReady(state({ isInvalidated: true }), false)).toBe(false)
  })

  it("seeds from the cache when the invalidated refetch failed", () => {
    expect(
      seedReady(state({ isInvalidated: true, status: "error" }), false)
    ).toBe(true)
  })

  it("seeds when no query state is cached", () => {
    expect(seedReady(undefined, false)).toBe(true)
  })
})
