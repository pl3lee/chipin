import { describe, expect, it } from "vitest"

import { errorMessage } from "./error-message"

describe("errorMessage", () => {
  it("reads the message of an error", () => {
    expect(errorMessage(new Error("offline"))).toBe("offline")
  })

  it("words a failed fetch instead of showing its raw message", () => {
    expect(errorMessage(new TypeError("Failed to fetch"))).toBe(
      "Can't reach your server. Check that it is running."
    )
  })

  it("uses a custom fallback when there is no message to read", () => {
    expect(errorMessage(undefined, "Could not join this group.")).toBe(
      "Could not join this group."
    )
    expect(
      errorMessage(new Error("offline"), "Could not join this group.")
    ).toBe("offline")
  })

  it("falls back when there is no message to read", () => {
    expect(errorMessage(new Error(""))).toBe(
      "Something went wrong. Please try again."
    )
    expect(errorMessage(undefined)).toBe(
      "Something went wrong. Please try again."
    )
    expect(errorMessage("offline")).toBe(
      "Something went wrong. Please try again."
    )
  })
})
