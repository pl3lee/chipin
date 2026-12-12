import { describe, expect, it } from "vitest"

import {
  equalWeights,
  formatPercent,
  isEqualSplit,
  parseWeight,
  weightPreview,
  weightsDiffer,
  weightsFromMembers,
} from "./default-split"

describe("parseWeight", () => {
  it("accepts positive whole numbers", () => {
    expect(parseWeight("1")).toBe(1)
    expect(parseWeight(" 4 ")).toBe(4)
    expect(parseWeight("100")).toBe(100)
  })

  it("rejects empty, zero, fractions and non-numbers", () => {
    expect(parseWeight("")).toBeNull()
    expect(parseWeight("0")).toBeNull()
    expect(parseWeight("1.5")).toBeNull()
    expect(parseWeight("two")).toBeNull()
    expect(parseWeight("-2")).toBeNull()
    expect(parseWeight("101")).toBeNull()
  })
})

describe("weightPreview", () => {
  it("turns weights into live percentages", () => {
    expect(
      weightPreview([
        { personId: "a", weight: 1 },
        { personId: "b", weight: 3 },
      ])
    ).toEqual([
      { percent: 25, personId: "a", weight: 1 },
      { percent: 75, personId: "b", weight: 3 },
    ])
  })

  it("clamps negative weights and survives a zero sum", () => {
    expect(
      weightPreview([
        { personId: "a", weight: 0 },
        { personId: "b", weight: 0 },
      ]).map((entry) => entry.percent)
    ).toEqual([0, 0])

    expect(
      weightPreview([
        { personId: "a", weight: -3 },
        { personId: "b", weight: 2 },
      ]).map((entry) => entry.percent)
    ).toEqual([0, 100])
  })
})

describe("formatPercent", () => {
  it("keeps one decimal only when needed", () => {
    expect(formatPercent(25)).toBe("25%")
    expect(formatPercent(33.3333)).toBe("33.3%")
    expect(formatPercent(100)).toBe("100%")
  })
})

describe("equalWeights", () => {
  it("gives everyone a weight of one", () => {
    expect(equalWeights(["a", "b", "c"])).toEqual([
      { personId: "a", weight: 1 },
      { personId: "b", weight: 1 },
      { personId: "c", weight: 1 },
    ])
  })
})

describe("weightsFromMembers", () => {
  it("falls back to one when a member has no default weight", () => {
    expect(
      weightsFromMembers([
        { default_weight: 4, id: "a", is_deleted: false },
        { default_weight: null, id: "b", is_deleted: false },
      ])
    ).toEqual([
      { personId: "a", weight: 4 },
      { personId: "b", weight: 1 },
    ])
  })

  it("leaves a deleted member out", () => {
    expect(
      weightsFromMembers([
        { default_weight: 4, id: "a", is_deleted: false },
        { default_weight: null, id: "gone", is_deleted: true },
        { default_weight: 2, id: "b", is_deleted: false },
      ])
    ).toEqual([
      { personId: "a", weight: 4 },
      { personId: "b", weight: 2 },
    ])
  })
})

describe("weightsDiffer", () => {
  it("compares order, ids and weights", () => {
    const base = [
      { personId: "a", weight: 1 },
      { personId: "b", weight: 2 },
    ]

    expect(weightsDiffer(base, base)).toBe(false)
    expect(weightsDiffer(base, [...base].reverse())).toBe(true)
    expect(weightsDiffer(base, [{ personId: "a", weight: 1 }])).toBe(true)
    expect(
      weightsDiffer(base, [
        { personId: "a", weight: 1 },
        { personId: "b", weight: 3 },
      ])
    ).toBe(true)
  })
})

describe("isEqualSplit", () => {
  it("is true when every weight matches the first", () => {
    expect(
      isEqualSplit([
        { personId: "a", weight: 2 },
        { personId: "b", weight: 2 },
      ])
    ).toBe(true)
    expect(
      isEqualSplit([
        { personId: "a", weight: 2 },
        { personId: "b", weight: 1 },
      ])
    ).toBe(false)
  })
})
