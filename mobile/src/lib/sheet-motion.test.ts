import { describe, expect, it } from "vitest"

import {
  SHEET_CLOSE_MS,
  SHEET_OPEN_MS,
  sheetMotion,
  sheetSlide,
} from "./sheet-motion"

describe("sheetMotion", () => {
  it("slides the panel in over an eased-out 250ms when asked to show", () => {
    expect(sheetMotion(true, false)).toEqual({
      durationMs: SHEET_OPEN_MS,
      easing: "ease-out",
      hides: false,
      toValue: 1,
    })
    expect(SHEET_OPEN_MS).toBe(250)
  })

  it("animates back in from the exit when shown again before it lands", () => {
    expect(sheetMotion(true, true)).toEqual(sheetMotion(true, false))
  })

  it("animates out over an eased-in 200ms, and hides once it lands", () => {
    expect(sheetMotion(false, true)).toEqual({
      durationMs: SHEET_CLOSE_MS,
      easing: "ease-in",
      hides: true,
      toValue: 0,
    })
    expect(SHEET_CLOSE_MS).toBe(200)
  })

  it("runs nothing for a sheet that is closed and already hidden", () => {
    expect(sheetMotion(false, false)).toBeNull()
  })
})

describe("sheetSlide", () => {
  it("starts the panel its own height below its resting place", () => {
    expect(sheetSlide(320, 844, false)).toBe(320)
  })

  it("starts a panel that has not measured a window below the bottom edge", () => {
    expect(sheetSlide(null, 844, false)).toBe(844)
  })

  it("keeps the panel in place for reduced motion, measured or not", () => {
    expect(sheetSlide(320, 844, true)).toBe(0)
    expect(sheetSlide(null, 844, true)).toBe(0)
  })
})
