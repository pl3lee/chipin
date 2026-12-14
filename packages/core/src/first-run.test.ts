import { describe, expect, it } from "vitest"

import {
  ADD_FRIEND_PARAM,
  ADD_FRIEND_VALUE,
  addFriendQuery,
  addFriendRequested,
} from "./first-run"

describe("addFriendQuery and addFriendRequested", () => {
  it("write and read the one add-friend link both clients use", () => {
    expect(ADD_FRIEND_PARAM).toBe("addFriend")
    expect(addFriendQuery()).toBe("addFriend=1")
    expect(addFriendRequested(ADD_FRIEND_VALUE)).toBe(true)
    expect(addFriendRequested("0")).toBe(false)
    expect(addFriendRequested(null)).toBe(false)
    expect(addFriendRequested(undefined)).toBe(false)
  })
})
