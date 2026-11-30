import { describe, expect, it } from "vitest"

import { displayName, midSentenceName, shortName } from "./person"

const alex = { id: "p1", name: "Alex Rivera" }

describe("person names", () => {
  it("shows You for the signed-in person", () => {
    expect(displayName(alex, "p1")).toBe("You")
    expect(midSentenceName(alex, "p1")).toBe("you")
  })

  it("falls back when the person is missing", () => {
    expect(displayName(null, "p1")).toBe("Someone")
    expect(midSentenceName(undefined, "p1", "someone")).toBe("someone")
  })

  it("shortens a name to its first word in a sentence", () => {
    expect(shortName({ is_deleted: false, name: "Alex Rivera" })).toBe("Alex")
  })

  it("keeps the whole name of a deleted person in a sentence", () => {
    expect(shortName({ is_deleted: true, name: "Deleted user" })).toBe(
      "Deleted user"
    )
  })
})
