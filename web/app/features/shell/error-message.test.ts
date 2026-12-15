import { describe, expect, it } from "vitest"

import { errorMessage } from "./error-message"

describe("errorMessage", () => {
  it("keeps the message of an answered API error", () => {
    const answered = Object.assign(new Error("Enter your name."), {
      status: 422,
    })

    expect(errorMessage(answered)).toBe("Enter your name.")
  })

  it("words a failed fetch instead of showing its raw message", () => {
    expect(errorMessage(new TypeError("Failed to fetch"))).toBe(
      "Can't reach your server. Check that it is running."
    )
    expect(
      errorMessage(
        new Error("fetch failed: java.net.ConnectException: Connection refused")
      )
    ).toBe("Can't reach your server. Check that it is running.")
  })

  it("uses a safe fallback for unknown errors instead of raw text", () => {
    expect(errorMessage(new Error("boom exploded"))).toBe(
      "Something went wrong. Please try again."
    )
    expect(
      errorMessage(new Error("boom exploded"), "Could not join this group.")
    ).toBe("Could not join this group.")
    expect(errorMessage(undefined, "Could not join this group.")).toBe(
      "Could not join this group."
    )
    expect(errorMessage("offline")).toBe(
      "Something went wrong. Please try again."
    )
  })
})
