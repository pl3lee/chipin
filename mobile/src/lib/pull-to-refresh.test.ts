import { describe, expect, it, vi } from "vitest"

import {
  initialPullToRefreshState,
  isRefreshing,
  type PullToRefreshEvent,
  pullToRefreshReducer,
  runRefetches,
} from "./pull-to-refresh"

const reduce = (events: readonly PullToRefreshEvent[]) =>
  events.reduce(pullToRefreshReducer, initialPullToRefreshState)

describe("pullToRefreshReducer", () => {
  it("stops the spinner when a focused screen's pull settles", () => {
    const pulling = reduce([
      { focused: true, type: "focusChanged" },
      { type: "pull" },
    ])
    expect(isRefreshing(pulling)).toBe(true)

    const settled = pullToRefreshReducer(pulling, { type: "settled" })
    expect(isRefreshing(settled)).toBe(false)
  })

  it("holds a spinner that settles while the screen is hidden", () => {
    const pulling = reduce([
      { focused: true, type: "focusChanged" },
      { type: "pull" },
    ])
    const hidden = pullToRefreshReducer(pulling, {
      focused: false,
      type: "focusChanged",
    })

    const settled = pullToRefreshReducer(hidden, { type: "settled" })
    expect(isRefreshing(settled)).toBe(true)
    expect(
      isRefreshing(pullToRefreshReducer(settled, { type: "settled" }))
    ).toBe(true)

    const back = pullToRefreshReducer(settled, {
      focused: true,
      type: "focusChanged",
    })
    expect(isRefreshing(back)).toBe(false)
  })

  it("keeps a second pull behind the first one", () => {
    const pulling = reduce([
      { focused: true, type: "focusChanged" },
      { type: "pull" },
      { type: "pull" },
      { type: "settled" },
    ])
    expect(isRefreshing(pulling)).toBe(true)
    expect(
      isRefreshing(pullToRefreshReducer(pulling, { type: "settled" }))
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
