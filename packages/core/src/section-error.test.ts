import { describe, expect, it } from "vitest"

import { sectionLoadError } from "./section-error"

describe("sectionLoadError", () => {
  it("names the failed section", () => {
    expect(sectionLoadError("expenses")).toEqual({
      title: "Couldn't load expenses.",
      body: null,
    })
    expect(sectionLoadError("totals")).toEqual({
      title: "Couldn't load totals.",
      body: null,
    })
  })

  it("reassures only for balances", () => {
    expect(sectionLoadError("balances")).toEqual({
      title: "Couldn't load balances.",
      body: "Your balances are unchanged.",
    })
  })
})
