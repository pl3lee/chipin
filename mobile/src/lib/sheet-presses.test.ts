import { describe, expect, it } from "vitest"

import { createSheetPresses, runsAfterDismiss } from "./sheet-presses"

describe("runsAfterDismiss", () => {
  it("waits for the dismiss on iOS, where Modal.onDismiss fires", () => {
    expect(runsAfterDismiss("ios")).toBe(true)
  })

  it("runs at once where Modal.onDismiss does not fire", () => {
    expect(runsAfterDismiss("android")).toBe(false)
    expect(runsAfterDismiss("web")).toBe(false)
  })
})

describe("createSheetPresses", () => {
  it("closes the sheet and holds the action until the dismiss on iOS", () => {
    const calls: string[] = []
    const presses = createSheetPresses("ios")

    presses.press(
      () => calls.push("share"),
      () => calls.push("close")
    )
    expect(calls).toEqual(["close"])

    presses.dismissed()
    expect(calls).toEqual(["close", "share"])
  })

  it("runs a held action once, and a dismiss with none runs nothing", () => {
    const actions: string[] = []
    const presses = createSheetPresses("ios")

    presses.dismissed()
    expect(actions).toEqual([])

    presses.press(
      () => actions.push("archive"),
      () => undefined
    )
    presses.dismissed()
    presses.dismissed()
    expect(actions).toEqual(["archive"])
  })

  it("closes and runs in that order at once elsewhere", () => {
    const calls: string[] = []
    const presses = createSheetPresses("android")

    presses.press(
      () => calls.push("settings"),
      () => calls.push("close")
    )
    expect(calls).toEqual(["close", "settings"])

    presses.dismissed()
    expect(calls).toEqual(["close", "settings"])
  })
})
