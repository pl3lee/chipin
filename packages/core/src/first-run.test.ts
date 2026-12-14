import { describe, expect, it } from "vitest"

import { addFriendQuery, addFriendRequested } from "./first-run"

describe("addFriendQuery and addFriendRequested", () => {
  it("round-trips: what the writer writes, the reader opens the form for", () => {
    const value = addFriendQuery().split("=")[1]

    expect(addFriendRequested(value)).toBe(true)
    expect(addFriendRequested("0")).toBe(false)
    expect(addFriendRequested(null)).toBe(false)
    expect(addFriendRequested(undefined)).toBe(false)
  })
})
