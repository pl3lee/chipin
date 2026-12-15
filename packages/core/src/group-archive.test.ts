import { describe, expect, it } from "vitest"

import { archivedGroupMessage, unarchivedGroupMessage } from "./group-archive"

describe("group archive messages", () => {
  it("names the group", () => {
    expect(archivedGroupMessage("Lisbon trip")).toBe("Archived Lisbon trip.")
    expect(unarchivedGroupMessage("Lisbon trip")).toBe(
      "Unarchived Lisbon trip."
    )
  })
})
