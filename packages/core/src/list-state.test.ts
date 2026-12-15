import { describe, expect, it } from "vitest"

import { listState } from "./list-state"

describe("listState", () => {
  it("is loading while the first fetch has produced neither data nor an error", () => {
    expect(listState({ count: 0, hasData: false, isError: false })).toBe(
      "loading"
    )
  })

  it("failed only when the query failed with no data", () => {
    expect(listState({ count: 0, hasData: false, isError: true })).toBe(
      "failed"
    )
  })

  it("keeps showing data after a failed refetch", () => {
    expect(listState({ count: 3, hasData: true, isError: true })).toBe("ready")
    expect(listState({ count: 0, hasData: true, isError: true })).toBe("empty")
  })

  it("is empty after a successful response with no rows, ready with rows", () => {
    expect(listState({ count: 0, hasData: true, isError: false })).toBe("empty")
    expect(listState({ count: 1, hasData: true, isError: false })).toBe("ready")
  })
})
