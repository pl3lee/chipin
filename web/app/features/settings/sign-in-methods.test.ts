import { describe, expect, it } from "vitest"

import { ApiError } from "~/lib/orval-fetch"

import {
  connectResultNotice,
  isSignInMethodsUnavailable,
  methodAddress,
  providerLabel,
  signInMethodErrorMessage,
} from "./sign-in-methods"

const refusal = (key: string, status = 409) =>
  new ApiError({
    data: { detail: "refused", key, title: "Conflict" },
    headers: new Headers(),
    status,
    statusText: "Conflict",
  })

describe("providerLabel", () => {
  it("names the providers this server offers", () => {
    expect(providerLabel("google")).toBe("Google")
    expect(providerLabel("apple")).toBe("Apple")
  })

  it("keeps a name it does not know", () => {
    expect(providerLabel("github")).toBe("github")
  })
})

describe("methodAddress", () => {
  it("shows the address a connected provider proved", () => {
    expect(
      methodAddress({
        connected: true,
        email: "ana@example.com",
        is_private_email: false,
        provider: "google",
      })
    ).toBe("ana@example.com")
  })

  it("hides Apple's relay address behind the words that explain it", () => {
    expect(
      methodAddress({
        connected: true,
        email: "abc@privaterelay.appleid.com",
        is_private_email: true,
        provider: "apple",
      })
    ).toBe("Hidden by Apple")
  })

  it("says a method is not connected yet", () => {
    expect(
      methodAddress({
        connected: false,
        email: null,
        is_private_email: false,
        provider: "apple",
      })
    ).toBe("Not connected")
  })
})

describe("connectResultNotice", () => {
  it("says what a finished connect did", () => {
    expect(connectResultNotice("connected")).toEqual({
      message: "Connected. You can sign in with it now.",
      tone: "success",
    })
  })

  it("explains each refusal in plain words", () => {
    for (const result of [
      "identity_in_use",
      "already_connected",
      "connect_expired",
      "not_available",
      "connect_failed",
    ]) {
      expect(connectResultNotice(result)?.tone).toBe("error")
    }
  })

  it("ignores a word it does not know, or none at all", () => {
    expect(connectResultNotice(null)).toBeNull()
    expect(connectResultNotice("something-new")).toBeNull()
  })
})

describe("signInMethodErrorMessage", () => {
  it("explains the refusal the server answered", () => {
    expect(signInMethodErrorMessage(refusal("last_sign_in_method"))).toBe(
      "This is your only way to sign in. Connect another one before disconnecting it."
    )
  })

  it("falls back to the request error for an unknown key", () => {
    expect(signInMethodErrorMessage(refusal("teapot"))).toBe("refused")
  })

  it("falls back to a sentence when nothing else is known", () => {
    expect(signInMethodErrorMessage(undefined)).toBe(
      "Something went wrong. Please try again."
    )
  })
})

describe("isSignInMethodsUnavailable", () => {
  it("hides the section from the App Review person", () => {
    expect(isSignInMethodsUnavailable(refusal("not_available", 403))).toBe(true)
  })

  it("keeps the section for any other failure", () => {
    expect(isSignInMethodsUnavailable(refusal("last_sign_in_method"))).toBe(
      false
    )
    expect(isSignInMethodsUnavailable(new Error("offline"))).toBe(false)
  })
})
