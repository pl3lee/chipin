import { describe, expect, it } from "vitest"

import { DEFAULT_GROUP_KIND, groupKind, isGroupKind } from "./group-kind"

describe("group kind catalog", () => {
  it("returns known kinds and falls back to other", () => {
    expect(groupKind("home")).toEqual({
      hint: "Rent, bills and shared living",
      id: "home",
      label: "Household",
    })
    expect(groupKind("office").id).toBe("other")
  })

  it("recognizes ids and provides the default", () => {
    expect(isGroupKind("trip")).toBe(true)
    expect(isGroupKind("Trip")).toBe(false)
    expect(DEFAULT_GROUP_KIND).toBe("home")
  })
})
