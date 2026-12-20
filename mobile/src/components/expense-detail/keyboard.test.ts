import { describe, expect, it, vi } from "vitest"

vi.mock("react-native", () => ({
  Keyboard: { addListener: vi.fn(() => ({ remove: vi.fn() })) },
  Platform: { OS: "ios" },
  View: () => null,
}))
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }),
}))

import type { ScrollTarget } from "@/lib/scroll-target"
import {
  type KeyboardScrollAttempt,
  keyboardInsetMode,
  keyboardOverlap,
  keyboardScrollHeight,
  keyboardViewportPadding,
  nextKeyboardScrollAttempt,
  planKeyboardScroll,
  scheduleKeyboardScrollFrame,
} from "../keyboard"

const composer: ScrollTarget = { key: "composer", seq: 1, y: 640 }

type Frame = () => void

const createFrames = () => {
  let next = 1
  const frames = new Map<number, Frame>()
  return {
    requestFrame: (callback: Frame) => {
      const id = next
      next += 1
      frames.set(id, callback)
      return id
    },
    cancelFrame: (id: number) => {
      frames.delete(id)
    },
    flush: () => {
      const queued = [...frames.values()]
      frames.clear()
      for (const callback of queued) {
        callback()
      }
    },
  }
}

describe("planKeyboardScroll", () => {
  it("holds a focused target while the keyboard is closed without scrolling", () => {
    expect(
      planKeyboardScroll({ height: 0, target: composer, wasOpen: false })
    ).toEqual({ target: composer, wasOpen: false, y: null })
  })

  it("scrolls once to the focused target when the keyboard opens", () => {
    const plan = planKeyboardScroll({
      height: 320,
      target: composer,
      wasOpen: false,
    })
    expect(plan).toEqual({ target: composer, wasOpen: true, y: 624 })
  })

  it("keeps the target while the keyboard height settles", () => {
    const plan = planKeyboardScroll({
      height: 300,
      target: composer,
      wasOpen: true,
    })
    expect(plan).toEqual({ target: composer, wasOpen: true, y: 624 })
  })

  it("spends the target when the keyboard hides so it cannot replay", () => {
    expect(
      planKeyboardScroll({ height: 0, target: composer, wasOpen: true })
    ).toEqual({ target: null, wasOpen: false, y: null })
  })
})

describe("keyboard scroll coordination", () => {
  it("uses raw keyboard height when an Android resize reports zero overlap", () => {
    const overlap = keyboardOverlap({
      height: 320,
      rootHeight: 820,
      screenY: 820,
    })
    expect(overlap).toBe(0)

    const height = keyboardScrollHeight(overlap, 320)
    expect(height).toBe(320)
    expect(
      planKeyboardScroll({ height, target: composer, wasOpen: false })
    ).toEqual({ target: composer, wasOpen: true, y: 624 })
  })

  it("keeps the target unspent until a scheduled frame actually scrolls", () => {
    const frames = createFrames()
    let scrolledSeq: number | null = null
    const scrolls: number[] = []
    const attempt: KeyboardScrollAttempt = { seq: 1, y: 624 }
    const schedule = () =>
      scheduleKeyboardScrollFrame({
        execute: () => {
          scrolls.push(attempt.y)
          return true
        },
        markScrolled: () => {
          scrolledSeq = attempt.seq
        },
        requestFrame: frames.requestFrame,
        cancelFrame: frames.cancelFrame,
      })

    const cancel = schedule()
    expect(scrolledSeq).toBeNull()
    cancel()

    expect(
      nextKeyboardScrollAttempt({
        target: composer,
        y: attempt.y,
        scrolledSeq,
      })
    ).toEqual(attempt)

    schedule()
    frames.flush()
    expect(scrolls).toEqual([624])
    expect(scrolledSeq).toBe(1)
  })

  it("keeps a focused composer visible after an interrupted keyboard opening", () => {
    const frames = createFrames()
    let scrolledSeq: number | null = null
    const scrolls: number[] = []
    const closed = planKeyboardScroll({
      height: 0,
      target: composer,
      wasOpen: false,
    })
    const opening = planKeyboardScroll({
      height: 280,
      target: closed.target,
      wasOpen: closed.wasOpen,
    })
    const firstAttempt = nextKeyboardScrollAttempt({
      target: opening.target,
      y: opening.y,
      scrolledSeq,
    })
    expect(firstAttempt).toEqual({ seq: 1, y: 624 })

    const scheduleAttempt = (attempt: KeyboardScrollAttempt) =>
      scheduleKeyboardScrollFrame({
        execute: () => {
          scrolls.push(attempt.y)
          return true
        },
        markScrolled: () => {
          scrolledSeq = attempt.seq
        },
        requestFrame: frames.requestFrame,
        cancelFrame: frames.cancelFrame,
      })

    if (firstAttempt === null) {
      throw new Error("expected a first scroll attempt")
    }
    const cancelFirst = scheduleAttempt(firstAttempt)
    cancelFirst()

    const settled = planKeyboardScroll({
      height: 320,
      target: opening.target,
      wasOpen: opening.wasOpen,
    })
    const secondAttempt = nextKeyboardScrollAttempt({
      target: settled.target,
      y: settled.y,
      scrolledSeq,
    })
    expect(secondAttempt).toEqual(firstAttempt)

    if (secondAttempt === null) {
      throw new Error("expected a rescheduled scroll attempt")
    }
    scheduleAttempt(secondAttempt)
    frames.flush()
    expect(scrolls).toEqual([624])
    expect(scrolledSeq).toBe(1)

    const settling = planKeyboardScroll({
      height: 300,
      target: settled.target,
      wasOpen: settled.wasOpen,
    })
    expect(
      nextKeyboardScrollAttempt({
        target: settling.target,
        y: settling.y,
        scrolledSeq,
      })
    ).toBeNull()
  })

  it("uses native iOS insets instead of manual padding while Android keeps padding", () => {
    expect(keyboardInsetMode("ios")).toBe("native")
    expect(keyboardViewportPadding("ios", 320)).toBe(0)
    expect(keyboardInsetMode("android")).toBe("padding")
    expect(keyboardViewportPadding("android", 320)).toBe(320)
  })
})
