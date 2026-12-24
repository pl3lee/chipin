import { describe, expect, it } from "vitest"

import {
  contentOffset,
  revealScrollDelta,
  type ScrollLayout,
} from "./scroll-offset"

const layouts = (
  entries: Record<string, ScrollLayout>
): Record<string, ScrollLayout> => entries

describe("contentOffset", () => {
  it("adds the offset of every container above the field", () => {
    // A payment form below the header and two suggestions, with the amount
    // field inside the form: the scroll has to reach 40 + 120 + 360.
    const page = layouts({
      amount: { parent: "form", y: 360 },
      form: { parent: "page", y: 120 },
      page: { y: 40 },
    })

    expect(contentOffset(page, "amount")).toBe(520)
  })

  it("uses a field's own offset when it sits in the scroll content", () => {
    expect(contentOffset(layouts({ amount: { y: 198 } }), "amount")).toBe(198)
  })

  it("skips a field that has not been laid out", () => {
    expect(contentOffset(layouts({ other: { y: 10 } }), "amount")).toBe(
      undefined
    )
  })

  it("falls back to what is known when a container has not been laid out", () => {
    expect(
      contentOffset(layouts({ amount: { parent: "form", y: 360 } }), "amount")
    ).toBe(360)
  })

  it("counts each container once when a parent loop points back", () => {
    const loop = layouts({
      a: { parent: "b", y: 10 },
      b: { parent: "a", y: 20 },
    })

    expect(contentOffset(loop, "a")).toBe(30)
  })
})

const revealBounds = {
  composerTop: 120,
  composerBottom: 166,
  viewportTop: 100,
  viewportBottom: 500,
  keyboardOverlap: 0,
}

describe("revealScrollDelta", () => {
  it("returns null when the whole row is visible including exact edges", () => {
    expect(revealScrollDelta(revealBounds)).toBeNull()
    expect(
      revealScrollDelta({
        ...revealBounds,
        composerTop: 100,
      })
    ).toBeNull()
    expect(
      revealScrollDelta({
        ...revealBounds,
        composerBottom: 500,
      })
    ).toBeNull()
  })

  it("scrolls up by the clipped amount plus an 8dp margin when above", () => {
    expect(
      revealScrollDelta({
        ...revealBounds,
        composerTop: 80,
        composerBottom: 126,
      })
    ).toBe(-28)
  })

  it("scrolls down by the clipped amount plus an 8dp margin when below", () => {
    expect(
      revealScrollDelta({
        ...revealBounds,
        composerTop: 460,
        composerBottom: 520,
      })
    ).toBe(28)
  })

  it("uses the keyboard inset as the visible bottom edge", () => {
    expect(
      revealScrollDelta({
        ...revealBounds,
        composerTop: 260,
        composerBottom: 310,
        keyboardOverlap: 200,
      })
    ).toBe(18)
    expect(
      revealScrollDelta({
        ...revealBounds,
        composerBottom: 300,
        keyboardOverlap: 200,
      })
    ).toBeNull()
  })
})
