import { describe, expect, it } from "vitest"

import { pushHref } from "./push-path"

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
    ["a missing path", undefined],
    ["a null path", null],
    ["a number", 42],
    ["an object", { path: `/expense/${EXPENSE_ID}` }],
    ["an empty string", ""],
    ["the root", "/"],
    ["a trailing slash", "/activity/"],
    ["a query on the activity path", "/activity?read=1"],
    ["an unknown prefix", `/payment/${EXPENSE_ID}`],
    ["an unknown tab", "/expenses"],
    ["a plural prefix", `/expanses/${EXPENSE_ID}`],
    ["a missing slash", `expense/${EXPENSE_ID}`],
    ["an absolute url", `https://getchipin.app/expense/${EXPENSE_ID}`],
    ["an id that is not a uuid", "/expense/not-a-uuid"],
    ["a short uuid", "/expense/0f7a1c62-3c8b-4d28-9a5e-2b1f4c6d8e9"],
    ["a long uuid", `/expense/${EXPENSE_ID}0`],
    ["a screen under the expense", `/expense/${EXPENSE_ID}/edit`],
    ["a trailing slash on the expense", `/expense/${EXPENSE_ID}/`],
    [
      "a group id that is not hex",
      "/group/zzzzzzzz-3c8b-4d28-9a5e-2b1f4c6d8e90",
    ],
  ])("ignores %s", (_label, path) => {
    expect(pushHref(path)).toBeNull()
  })
})
