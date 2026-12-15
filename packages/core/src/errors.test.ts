import { describe, expect, it } from "vitest"

import {
  friendlyErrorMessage,
  genericErrorMessage,
  isNetworkError,
  isRetryableError,
  networkFailureMessage,
} from "./errors"

describe("isNetworkError", () => {
  it("recognizes fetch failures with no answer", () => {
    expect(isNetworkError(new TypeError("Failed to fetch"))).toBe(true)
    expect(isNetworkError(new Error("Network request failed"))).toBe(true)
    expect(isNetworkError(new Error("Load failed"))).toBe(true)
  })

  it("recognizes Android transport failures", () => {
    expect(
      isNetworkError(
        new Error(
          "fetch failed: java.net.ConnectException: Failed to connect to /10.0.2.2:26573"
        )
      )
    ).toBe(true)
    expect(isNetworkError(new Error("java.net.ConnectException"))).toBe(true)
    expect(
      isNetworkError(new Error("java.net.SocketTimeoutException: timeout"))
    ).toBe(true)
    expect(isNetworkError(new Error("Network request failed"))).toBe(true)
    expect(isNetworkError(new Error("The request timed out"))).toBe(true)
    expect(
      isNetworkError(new Error("connect ECONNREFUSED 10.0.2.2:26573"))
    ).toBe(true)
  })

  it("does not call answered errors network failures", () => {
    expect(isNetworkError({ status: 503 })).toBe(false)
    expect(isNetworkError(new Error("offline"))).toBe(false)
    expect(networkFailureMessage).toBe(
      "Can't reach your server. Check that it is running."
    )
  })
})

describe("friendlyErrorMessage", () => {
  it("maps transport failures to the network message", () => {
    expect(
      friendlyErrorMessage(
        new Error("fetch failed: java.net.ConnectException: refused")
      )
    ).toBe(networkFailureMessage)
    expect(friendlyErrorMessage(new Error("Network request failed"))).toBe(
      networkFailureMessage
    )
  })

  it("never shows raw exception text for unknown errors", () => {
    expect(
      friendlyErrorMessage(new Error("fetch failed: boom at /private/path"))
    ).toBe(networkFailureMessage)
    expect(friendlyErrorMessage(new Error("boom"))).toBe(genericErrorMessage)
    expect(friendlyErrorMessage("boom")).toBe(genericErrorMessage)
    expect(friendlyErrorMessage(null)).toBe(genericErrorMessage)
    expect(friendlyErrorMessage(undefined, "Try again later.")).toBe(
      "Try again later."
    )
  })

  it("keeps the message of an answered error with a status", () => {
    expect(
      friendlyErrorMessage({
        message: "That name is already taken.",
        status: 422,
      })
    ).toBe("That name is already taken.")
    expect(friendlyErrorMessage({ status: 500 })).toBe(genericErrorMessage)
  })
})

describe("isRetryableError", () => {
  it("retries server errors", () => {
    expect(isRetryableError({ status: 500 })).toBe(true)
    expect(isRetryableError({ status: 503 })).toBe(true)
    expect(isRetryableError({ status: 599 })).toBe(true)
  })

  it("does not retry answers that will not change", () => {
    expect(isRetryableError({ status: 422 })).toBe(false)
    expect(isRetryableError({ status: 404 })).toBe(false)
    expect(isRetryableError({ status: 401 })).toBe(false)
    expect(isRetryableError({ status: 600 })).toBe(false)
  })

  it("retries failures with no answer at all", () => {
    expect(isRetryableError(new TypeError("Failed to fetch"))).toBe(true)
    expect(isRetryableError(new Error("Load failed"))).toBe(true)
  })

  it("does not retry an error without a status or a network cause", () => {
    expect(isRetryableError(new Error("boom"))).toBe(false)
  })

  it("does not retry what is not an error", () => {
    expect(isRetryableError({})).toBe(false)
    expect(isRetryableError(null)).toBe(false)
    expect(isRetryableError("boom")).toBe(false)
  })
})
