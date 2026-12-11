import { describe, expect, it } from "vitest"

import { shouldAskPermission } from "./permission"

describe("shouldAskPermission", () => {
  it.each([
    ["undetermined", true],
    ["granted", false],
    ["denied", false],
    ["", false],
    ["provisional", false],
  ])("answers %s with %s", (status, asked) => {
    expect(shouldAskPermission(status)).toBe(asked)
  })
})
