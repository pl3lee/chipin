import { describe, expect, it } from "vitest"

import { groupDeleteBlocker } from "./group-archive"

describe("groupDeleteBlocker", () => {
  it.each([
    [
      { archived: false, balancesSettled: true },
      "Archive this group before you delete it.",
    ],
    [
      { archived: false, balancesSettled: false },
      "Archive this group before you delete it.",
    ],
    [
      { archived: true, balancesSettled: false },
      "Only possible when every balance is zero.",
    ],
    [{ archived: true, balancesSettled: true }, null],
  ] as const)("returns %j", (input, blocker) => {
    expect(groupDeleteBlocker(input)).toEqual(blocker)
  })
})
