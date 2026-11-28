import { describe, expect, it } from "vitest"

import { ApiError } from "../api/api-error"
import {
  balanceNotSettledDetail,
  groupErrorMessage,
  isNotFoundError,
} from "./group-error"

const apiError = (status: number, data: unknown) =>
  new ApiError({ data, headers: new Headers(), status, statusText: "" })

describe("balanceNotSettledDetail", () => {
  it("strips the machine key and reads like a sentence", () => {
    expect(
      balanceNotSettledDetail(
        apiError(409, {
          detail:
            "balance_not_settled: every member's balance in this group must be zero",
          key: "invalid_request",
        })
      )
    ).toBe("Every member's balance in this group must be zero.")
  })

  it("explains a bare balance_not_settled", () => {
    expect(
      balanceNotSettledDetail(
        apiError(409, {
          detail: "balance_not_settled:",
          key: "invalid_request",
        })
      )
    ).toBe("Every balance in this group must be zero first.")
  })

  it("is null for other errors", () => {
    expect(
      balanceNotSettledDetail(apiError(422, { detail: "name is too long" }))
    ).toBeNull()
    expect(balanceNotSettledDetail(new Error("offline"))).toBeNull()
    expect(balanceNotSettledDetail(undefined)).toBeNull()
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

describe("groupErrorMessage", () => {
  it("prefers the readable balance message", () => {
    expect(
      groupErrorMessage(
        apiError(409, {
          detail: "balance_not_settled: Ann has an unpaid balance",
        })
      )
    ).toBe("Ann has an unpaid balance.")
  })

  it("falls back to the API detail and then to a default", () => {
    expect(
      groupErrorMessage(apiError(422, { detail: "kind must be one of home" }))
    ).toBe("kind must be one of home")
    expect(groupErrorMessage(undefined)).toBe(
      "Something went wrong. Please try again."
    )
  })
})
