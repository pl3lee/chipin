import { describe, expect, it } from "vitest"

import {
  addFriendQuery,
  addFriendRequested,
  START_LOOK_AROUND_BODY,
  START_WITH_SOMETHING_BODY,
} from "./first-run"

describe("addFriendQuery and addFriendRequested", () => {
  it("round-trips: what the writer writes, the reader opens the form for", () => {
    const value = addFriendQuery().split("=")[1]

    expect(addFriendRequested(value)).toBe(true)
    expect(addFriendRequested("0")).toBe(false)
    expect(addFriendRequested(null)).toBe(false)
    expect(addFriendRequested(undefined)).toBe(false)
  })
})

describe("first-run start copy", () => {
  it("describes three choices instead of two", () => {
    expect(START_WITH_SOMETHING_BODY).toBe(
      "Each takes about a minute. You can do the others from the app any time."
    )
    expect(START_LOOK_AROUND_BODY).toBe(
      "Look at the app first. You can still create a group or add a friend later."
    )
  })
})
