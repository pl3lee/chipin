import { describe, expect, it } from "vitest"

import { pushHref, pushPathAcked, pushPathMatches } from "./push-path"

const EXPENSE_ID = "0f7a1c62-3c8b-4d28-9a5e-2b1f4c6d8e90"
const GROUP_ID = "1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d"
const FRIEND_ID = "9e8d7c6b-5a49-4382-8170-6f5e4d3c2b1a"

describe("pushHref", () => {
  it.each([
    [`/expense/${EXPENSE_ID}`, `/expense/${EXPENSE_ID}`],
    [`/group/${GROUP_ID}`, `/group/${GROUP_ID}`],
    [`/friend/${FRIEND_ID}`, `/friend/${FRIEND_ID}`],
    ["/activity", "/(tabs)/activity"],
  ])("opens %s", (path, href) => {
    expect(pushHref(path)).toBe(href)
  })

  it.each([
    ["an unknown prefix", `/payment/${EXPENSE_ID}`],
    ["an id that is not a uuid", "/expense/not-a-uuid"],
    ["a screen under the route", `/expense/${EXPENSE_ID}/edit`],
    ["a value that is not a string", undefined],
  ])("ignores %s", (_label, path) => {
    expect(pushHref(path)).toBeNull()
  })
})

describe("pushPathMatches", () => {
  it.each([
    ["/activity", "/(tabs)/activity", true],
    ["/(tabs)/activity", "/(tabs)/activity", true],
    [`/expense/${EXPENSE_ID}`, `/expense/${EXPENSE_ID}`, true],
    ["/expense/other", `/expense/${EXPENSE_ID}`, false],
    ["/(tabs)", "/(tabs)/activity", false],
  ])("pathname %s vs %s is %s", (pathname, href, expected) => {
    expect(pushPathMatches(pathname, href)).toBe(expected)
  })
})

describe("pushPathAcked", () => {
  const pending = {
    path: "/expense/0f7a1c62-3c8b-4d28-9a5e-2b1f4c6d8e90",
    storedAt: 1000,
  }

  it("acks only on the destination after a fresh-enough person answer", () => {
    expect(pushPathAcked(pending.path, 1000, pending)).toBe(true)
    expect(pushPathAcked(pending.path, 999, pending)).toBe(false)
    expect(pushPathAcked("/", 2000, pending)).toBe(false)
    expect(
      pushPathAcked("/activity", 2000, {
        path: "/(tabs)/activity",
        storedAt: 1000,
      })
    ).toBe(true)
  })
})
