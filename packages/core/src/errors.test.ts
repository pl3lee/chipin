import { describe, expect, it } from "vitest"

import { isRetryableError } from "./errors"

describe("isRetryableError", () => {
  it("retries server errors", () => {
    expect(isRetryableError({ status: 500 })).toBe(true)
    expect(isRetryableError({ status: 503 })).toBe(true)
  })

  it("does not retry answers that will not change", () => {
    expect(isRetryableError({ status: 422 })).toBe(false)
    expect(isRetryableError({ status: 404 })).toBe(false)
    expect(isRetryableError({ status: 401 })).toBe(false)
  })

  it("retries failures with no answer at all", () => {
    expect(isRetryableError(new TypeError("Failed to fetch"))).toBe(true)
    expect(isRetryableError(new Error("boom"))).toBe(true)
  })

  it("does not retry what is not an error", () => {
    expect(isRetryableError({})).toBe(false)
    expect(isRetryableError(null)).toBe(false)
    expect(isRetryableError("boom")).toBe(false)
  })
})
