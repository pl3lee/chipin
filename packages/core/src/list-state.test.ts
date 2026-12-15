import { describe, expect, it } from "vitest"

import {
  listState,
  type NextPageStateInput,
  nextPageFailureKey,
  nextPageState,
} from "./list-state"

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

  it("never lets placeholder data establish emptiness", () => {
    expect(
      listState({
        count: 0,
        hasData: true,
        isError: false,
        isPlaceholderData: true,
      })
    ).toBe("loading")
    expect(
      listState({
        count: 2,
        hasData: true,
        isError: false,
        isPlaceholderData: true,
      })
    ).toBe("ready")
  })

  it("is empty after a successful response with no rows, ready with rows", () => {
    expect(listState({ count: 0, hasData: true, isError: false })).toBe("empty")
    expect(listState({ count: 1, hasData: true, isError: false })).toBe("ready")
  })
})

describe("nextPageState", () => {
  const keyA = ["expenses", { group_id: "g1" }, "infinite"] as const
  const keyB = ["expenses", { group_id: "g2" }, "infinite"] as const
  const base: NextPageStateInput = {
    failedCursor: nextPageFailureKey(keyA, "cursor-2"),
    isFetchNextPageError: false,
    isFetchingNextPage: false,
    nextCursor: "cursor-2",
    queryKey: keyA,
  }

  it("keeps the error after a repeat failure and a background refetch", () => {
    expect(nextPageState(base)).toEqual({
      blocked: true,
      failed: true,
      fetching: false,
    })
    expect(
      nextPageState({
        ...base,
        isFetchNextPageError: true,
        isFetchingNextPage: true,
      })
    ).toEqual({ blocked: true, failed: false, fetching: true })
    expect(nextPageState({ ...base, isFetchNextPageError: true })).toEqual({
      blocked: true,
      failed: true,
      fetching: false,
    })
  })

  it("blocks only the query that failed, at the cursor that failed", () => {
    expect(nextPageState({ ...base, queryKey: keyB })).toEqual({
      blocked: false,
      failed: false,
      fetching: false,
    })
    expect(nextPageState({ ...base, nextCursor: "cursor-3" })).toEqual({
      blocked: false,
      failed: false,
      fetching: false,
    })
    expect(nextPageState({ ...base, failedCursor: null })).toEqual({
      blocked: false,
      failed: false,
      fetching: false,
    })
  })

  it("shows the first failure before the latch is recorded", () => {
    expect(
      nextPageState({ ...base, failedCursor: null, isFetchNextPageError: true })
    ).toEqual({ blocked: false, failed: true, fetching: false })
  })
})
