import { describe, expect, it } from "vitest"

import { DEFAULT_GROUP_KIND, groupKind, isGroupKind } from "./group-kind"

describe("groupKind", () => {
  it("reads the definition for a known kind", () => {
    expect(groupKind("trip")).toMatchObject({ id: "trip", label: "Trip" })
    expect(groupKind("couple").hint).toBe("Two people sharing everything")
  })

  it("falls back to other for a kind it does not know", () => {
    expect(groupKind("office").id).toBe("other")
    expect(groupKind("").label).toBe("Other")
  })
})

describe("isGroupKind", () => {
  it("accepts every known kind and nothing else", () => {
    expect(isGroupKind("home")).toBe(true)
    expect(isGroupKind("other")).toBe(true)
    expect(isGroupKind("Home")).toBe(false)
    expect(isGroupKind("nonsense")).toBe(false)
  })

  it("defaults a new group to home", () => {
    expect(DEFAULT_GROUP_KIND).toBe("home")
  })
})
