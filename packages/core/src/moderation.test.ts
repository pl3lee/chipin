import { describe, expect, it } from "vitest"
import { moderationMessage } from "./moderation"

describe("moderationMessage", () => {
  it("describes recognized fields from a successful write", () => {
    const headers = new Headers({
      "Chipin-Masked-Fields": "expense_description, item_name, future_field",
    })
    expect(moderationMessage(headers)).toBe(
      "Profanity was masked in: expense description, item names."
    )
  })

  it("stays silent for unchanged saves and unknown fields", () => {
    expect(moderationMessage(new Headers())).toBeNull()
    expect(
      moderationMessage(new Headers({ "Chipin-Masked-Fields": "future_field" }))
    ).toBeNull()
  })
})
