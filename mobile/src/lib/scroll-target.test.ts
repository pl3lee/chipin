import { describe, expect, it } from "vitest"

import { nextScrollTarget, type ScrollTarget } from "./scroll-target"

const amount: ScrollTarget = { key: "amount", seq: 1, y: 198 }

describe("nextScrollTarget", () => {
  it("follows the field that took focus and counts a second focus", () => {
    const first = nextScrollTarget(null, {
      key: "amount",
      kind: "focus",
      y: 198,
    })

    expect(first).toEqual({ key: "amount", seq: 1, y: 198 })
    expect(
      nextScrollTarget(first, { key: "note", kind: "focus", y: 700 })
    ).toEqual({ key: "note", seq: 2, y: 700 })
  })

  it("clears the target when the field itself loses focus", () => {
    expect(nextScrollTarget(amount, { key: "amount", kind: "blur" })).toBeNull()
  })

  it("keeps the new target when the old field reports its blur late", () => {
    const note = nextScrollTarget(amount, {
      key: "note",
      kind: "focus",
      y: 700,
    })

    expect(nextScrollTarget(note, { key: "amount", kind: "blur" })).toBe(note)
  })

  it("spends the target when the keyboard is dismissed", () => {
    expect(nextScrollTarget(amount, { kind: "keyboardHidden" })).toBeNull()
    expect(nextScrollTarget(null, { kind: "keyboardHidden" })).toBeNull()
  })
})
