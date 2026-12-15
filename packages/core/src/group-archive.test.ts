import { describe, expect, it } from "vitest"

import { groupDeleteState } from "./group-archive"

describe("groupDeleteState", () => {
  it.each([
    [
      { archived: false, balancesSettled: true },
      {
        allowed: false,
        hint: "Archive this group before you delete it.",
      },
    ],
    [
      { archived: false, balancesSettled: false },
      {
        allowed: false,
        hint: "Archive this group before you delete it.",
      },
    ],
    [
      { archived: true, balancesSettled: false },
      {
        allowed: false,
        hint: "Only possible when every balance is zero.",
      },
    ],
    [
      { archived: true, balancesSettled: true },
      {
        allowed: true,
        hint: "Only possible when every balance is zero.",
      },
    ],
  ] as const)("returns %j", (input, state) => {
    expect(groupDeleteState(input)).toEqual(state)
  })
})
