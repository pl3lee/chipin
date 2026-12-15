import { describe, expect, it } from "vitest"

import { type ListStateInput, listState } from "./list-state"

const base: ListStateInput = {
  count: 0,
  hasData: false,
  isError: false,
  isLoading: false,
  isPending: false,
}

describe("listState", () => {
  it("is loading while the first fetch is pending or paused", () => {
    expect(listState({ ...base, isLoading: true, isPending: true })).toBe(
      "loading"
    )
    expect(listState({ ...base, isPending: true })).toBe("loading")
  })

  it("failed only when the query failed with no data", () => {
    expect(listState({ ...base, isError: true })).toBe("failed")
  })

  it("keeps showing data after a failed refetch", () => {
    expect(listState({ ...base, count: 3, hasData: true, isError: true })).toBe(
      "ready"
    )
    expect(listState({ ...base, hasData: true, isError: true })).toBe("empty")
  })

  it("is empty after a successful response with no rows, ready with rows", () => {
    expect(listState({ ...base, hasData: true })).toBe("empty")
    expect(listState({ ...base, count: 1, hasData: true })).toBe("ready")
  })
})
