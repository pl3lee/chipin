import { describe, expect, it } from "vitest"

import { createSheetPresses } from "./sheet-presses"

describe("createSheetPresses", () => {
  it("closes the sheet and holds the action until the sheet is gone", () => {
    const calls: string[] = []
    const presses = createSheetPresses()

    presses.press(
      () => calls.push("share"),
      () => calls.push("close")
    )
    expect(calls).toEqual(["close"])

    presses.dismissed()
    expect(calls).toEqual(["close", "share"])
  })

  it("runs the first pressed row and ignores the rest", () => {
    const calls: string[] = []
    const presses = createSheetPresses()

    presses.press(
      () => calls.push("archive"),
      () => calls.push("close")
    )
    presses.press(
      () => calls.push("delete"),
      () => calls.push("close")
    )
    presses.dismissed()

    expect(calls).toEqual(["close", "archive"])
  })

  it("runs a held action once, and a dismiss with none runs nothing", () => {
    const actions: string[] = []
    const presses = createSheetPresses()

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

  it("takes rows again once the sheet opens", () => {
    const actions: string[] = []
    const presses = createSheetPresses()

    presses.press(
      () => actions.push("first"),
      () => undefined
    )
    presses.dismissed()
    presses.opened()
    presses.press(
      () => actions.push("second"),
      () => undefined
    )
    presses.dismissed()

    expect(actions).toEqual(["first", "second"])
  })

  it("drops a held action when the sheet opens again", () => {
    const actions: string[] = []
    const presses = createSheetPresses()

    presses.press(
      () => actions.push("first"),
      () => undefined
    )
    presses.opened()
    presses.press(
      () => actions.push("second"),
      () => undefined
    )
    presses.dismissed()

    expect(actions).toEqual(["second"])
  })
})
