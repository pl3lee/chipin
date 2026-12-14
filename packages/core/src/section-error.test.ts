import { describe, expect, it } from "vitest"
import { sectionLoadError } from "./section-error"

describe("sectionLoadError", () => {
  it("names each section that failed to load", () => {
    expect(sectionLoadError("expenses")).toEqual({
      title: "Couldn't load expenses.",
      body: null,
    })
    expect(sectionLoadError("totals")).toEqual({
      title: "Couldn't load totals.",
      body: null,
    })
  })

  it("reassures only balances, whose figures never change on a failed read", () => {
    expect(sectionLoadError("balances")).toEqual({
      title: "Couldn't load balances.",
      body: "Your balances are unchanged.",
    })
  })
})
