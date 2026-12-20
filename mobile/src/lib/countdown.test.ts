import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { createCountdownStore } from "./countdown"

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe("countdown store", () => {
  it("ticks once a second and stops at zero", () => {
    const countdown = createCountdownStore(2)
    const seen: number[] = []
    const unsubscribe = countdown.subscribe(() => {
      seen.push(countdown.getSnapshot())
    })

    expect(countdown.getSnapshot()).toBe(2)
    vi.advanceTimersByTime(2000)
    expect(countdown.getSnapshot()).toBe(0)
    expect(seen).toEqual([1, 0])

    vi.advanceTimersByTime(5000)
    expect(seen).toEqual([1, 0])
    expect(vi.getTimerCount()).toBe(0)
    unsubscribe()
  })

  it("restarts from the reset value", () => {
    const countdown = createCountdownStore(5)
    const seen: number[] = []
    const unsubscribe = countdown.subscribe(() => {
      seen.push(countdown.getSnapshot())
    })

    vi.advanceTimersByTime(1000)
    countdown.reset(2)
    expect(countdown.getSnapshot()).toBe(2)
    vi.advanceTimersByTime(1999)
    expect(countdown.getSnapshot()).toBe(1)
    vi.advanceTimersByTime(1)
    expect(countdown.getSnapshot()).toBe(0)
    expect(seen).toEqual([4, 2, 1, 0])
    unsubscribe()
  })

  it("clears its timer when the last subscriber leaves", () => {
    const countdown = createCountdownStore(3)
    const listener = vi.fn()
    const unsubscribe = countdown.subscribe(listener)

    vi.advanceTimersByTime(1000)
    expect(listener).toHaveBeenCalledTimes(1)
    unsubscribe()
    expect(vi.getTimerCount()).toBe(0)

    vi.advanceTimersByTime(5000)
    expect(countdown.getSnapshot()).toBe(2)
    expect(listener).toHaveBeenCalledTimes(1)
  })
})
