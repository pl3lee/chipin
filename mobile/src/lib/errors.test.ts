import { describe, expect, it } from "vitest"

import { ApiError } from "../api/api-error"
import { describeError, isNotFoundError } from "./errors"

const apiError = (status: number, data: unknown) =>
  new ApiError({ data, headers: new Headers(), status, statusText: "" })

describe("describeError", () => {
  it("maps a network failure on a group action to the server-unreachable text", () => {
    expect(describeError(new Error("Network request failed"))).toBe(
      "Can't reach your server. Check that it is running."
    )
    expect(describeError(new Error("Failed to fetch"))).toBe(
      "Can't reach your server. Check that it is running."
    )
    expect(
      describeError(new Error("fetch failed: java.net.ConnectException"))
    ).toBe("Can't reach your server. Check that it is running.")
  })

  it("maps a 401 to the ended-session text", () => {
    expect(describeError(apiError(401, { detail: "expired" }))).toBe(
      "Your session ended. Sign in again."
    )
  })

  it("shows a balance_not_settled detail exactly as the API wrote it", () => {
    expect(
      describeError(
        apiError(409, {
          detail:
            "Ann still has a balance with you (owes you USD 3.33). Settle up before removing them.",
          key: "balance_not_settled",
        })
      )
    ).toBe(
      "Ann still has a balance with you (owes you USD 3.33). Settle up before removing them."
    )
  })

  it("falls back to the API detail and then to the fallback", () => {
    expect(
      describeError(apiError(422, { detail: "kind must be one of home" }))
    ).toBe("kind must be one of home")
    expect(describeError(new Error("offline"))).toBe(
      "Something went wrong. Try again."
    )
    expect(describeError(undefined)).toBe("Something went wrong. Try again.")
    expect(describeError(new Error(""), "Custom fallback.")).toBe(
      "Custom fallback."
    )
  })
})

describe("isNotFoundError", () => {
  it("is true only for a 404 from the API", () => {
    expect(isNotFoundError(apiError(404, { key: "not_found" }))).toBe(true)
    expect(isNotFoundError(apiError(409, { key: "invalid_request" }))).toBe(
      false
    )
    expect(isNotFoundError(new Error("Network request failed"))).toBe(false)
    expect(isNotFoundError(undefined)).toBe(false)
  })
})
