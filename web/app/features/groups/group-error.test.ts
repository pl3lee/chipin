import { describe, expect, it } from "vitest"

import { ApiError } from "~/lib/orval-fetch"

import { balanceNotSettledDetail, groupErrorMessage } from "./group-error"

const apiError = (status: number, data: unknown) =>
  new ApiError({
    data,
    headers: new Headers(),
    status,
    statusText: "",
  })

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

  it("does not double a period the detail already ends with", () => {
    expect(
      balanceNotSettledDetail(
        apiError(409, {
          detail:
            "balance_not_settled: Grandma still has a balance in this group (owes USD 3.33). Settle up before removing them.",
          key: "invalid_request",
        })
      )
    ).toBe(
      "Grandma still has a balance in this group (owes USD 3.33). Settle up before removing them."
    )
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
      balanceNotSettledDetail(
        apiError(422, { detail: "name must be between 1 and 80 characters" })
      )
    ).toBeNull()
    expect(balanceNotSettledDetail(new Error("offline"))).toBeNull()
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
