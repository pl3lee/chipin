import { describe, expect, it } from "vitest"

import {
  GOTO_ROUTES,
  GOTO_TIMEOUT_MS,
  initialGotoState,
  reduceGotoKey,
} from "./shell-hotkeys"

const start = 1000

const press = (keys: string[], now = start) => {
  let state = initialGotoState
  let target = null
  for (const key of keys) {
    const next = reduceGotoKey(state, key, now)
    state = next.state
    target = next.target
  }
  return { state, target }
}

describe("reduceGotoKey", () => {
  it("navigates on G then D, G then A and G then E", () => {
    expect(press(["g", "d"]).target).toBe("home")
    expect(press(["g", "a"]).target).toBe("activity")
    expect(press(["g", "e"]).target).toBe("expenses")
  })

  it("exposes the route for every target", () => {
    expect(GOTO_ROUTES).toEqual({
      activity: "/app/activity",
      expenses: "/app/expenses",
      home: "/app",
    })
  })

  it("ignores a target key without the G prefix", () => {
    expect(press(["d"]).target).toBeNull()
    expect(press(["e"]).state.pendingSince).toBeNull()
  })

  it("expires the G prefix after the timeout", () => {
    const first = reduceGotoKey(initialGotoState, "g", start)
    const late = reduceGotoKey(first.state, "d", start + GOTO_TIMEOUT_MS + 1)

    expect(late.target).toBeNull()
    expect(late.state.pendingSince).toBeNull()
  })

  it("arms the prefix again on a second G", () => {
    const first = press(["g"]).state
    const second = reduceGotoKey(first, "g", start + 50)

    expect(second.state.pendingSince).toBe(start + 50)
    expect(second.target).toBeNull()
  })
})
