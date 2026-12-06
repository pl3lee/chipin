import { describe, expect, it, vi } from "vitest"

import {
  initialPullToRefreshState,
  isRefreshing,
  needsRemountOnReturn,
  PULL_SETTLE_REMOUNT_MS,
  type PullToRefreshEvent,
  pullToRefreshReducer,
  runRefetches,
} from "./pull-to-refresh"

const reduce = (events: readonly PullToRefreshEvent[]) =>
  events.reduce(pullToRefreshReducer, initialPullToRefreshState)

describe("pullToRefreshReducer", () => {
  it("shows the spinner from the pull until it settles", () => {
    const pulling = reduce([{ type: "pull" }])
    expect(isRefreshing(pulling)).toBe(true)

    const settled = pullToRefreshReducer(pulling, { type: "settled" })
    expect(isRefreshing(settled)).toBe(false)
  })

  it("keeps a second pull behind the first one", () => {
    const pulling = reduce([{ type: "pull" }, { type: "pull" }])
    expect(isRefreshing(pulling)).toBe(true)

    const first = pullToRefreshReducer(pulling, { type: "settled" })
    expect(isRefreshing(first)).toBe(true)
    expect(isRefreshing(pullToRefreshReducer(first, { type: "settled" }))).toBe(
      false
    )
  })

  it("stays idle when a settle arrives without a pull", () => {
    const settled = reduce([{ type: "settled" }])
    expect(isRefreshing(settled)).toBe(false)
  })
})

describe("needsRemountOnReturn", () => {
  const blurAt = 1_000_000

  it("remounts when the screen blurred while the pull was running", () => {
    expect(needsRemountOnReturn(reduce([{ type: "pull" }]), null, blurAt)).toBe(
      true
    )
  })

  it("remounts when the pull settled 300ms before the blur", () => {
    expect(
      needsRemountOnReturn(initialPullToRefreshState, blurAt - 300, blurAt)
    ).toBe(true)
  })

  it("keeps the scroll view when the pull settled 2000ms before the blur", () => {
    expect(
      needsRemountOnReturn(initialPullToRefreshState, blurAt - 2000, blurAt)
    ).toBe(false)
  })

  it("keeps the scroll view when the screen never pulled", () => {
    expect(needsRemountOnReturn(initialPullToRefreshState, null, blurAt)).toBe(
      false
    )
  })

  it("counts the threshold itself as long enough ago", () => {
    expect(
      needsRemountOnReturn(
        initialPullToRefreshState,
        blurAt - PULL_SETTLE_REMOUNT_MS,
        blurAt
      )
    ).toBe(false)
  })
})

describe("runRefetches", () => {
  it("runs every refetch in parallel and settles once", async () => {
    const settled = vi.fn()
    const started: string[] = []
    const first = vi.fn(() => {
      started.push("first")
      return Promise.resolve(null)
    })
    const second = vi.fn(() => {
      started.push("second")
      return Promise.resolve(null)
    })

    await runRefetches([first, second], settled)

    expect(started).toEqual(["first", "second"])
    expect(settled).toHaveBeenCalledTimes(1)
  })

  it("settles when a refetch rejects", async () => {
    const settled = vi.fn()

    await runRefetches(
      [() => Promise.reject(new Error("Can't reach your server."))],
      settled
    )

    expect(settled).toHaveBeenCalledTimes(1)
  })
})
