import { describe, expect, it } from "vitest"

import { ApiError } from "@/api/api-error"

import {
  appleConnectRequest,
  connectResultMessage,
  methodDetail,
  providerLabel,
  readConnectReturn,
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
})

describe("methodDetail", () => {
  it("shows the address a connected provider proved", () => {
    expect(
      methodDetail({
        connected: true,
        email: "ana@example.com",
        is_private_email: false,
        provider: "google",
      })
    ).toBe("ana@example.com")
  })

  it("hides Apple's relay address behind the words that explain it", () => {
    expect(
      methodDetail({
        connected: true,
        email: "abc@privaterelay.appleid.com",
        is_private_email: true,
        provider: "apple",
      })
    ).toBe("Hidden by Apple")
  })

  it("says a method is not connected yet", () => {
    expect(
      methodDetail({
        connected: false,
        email: null,
        is_private_email: false,
        provider: "apple",
      })
    ).toBe("Not connected")
  })
})

describe("connectResultMessage", () => {
  it("says what a finished connect did", () => {
    expect(connectResultMessage("connected")).toBe(
      "Connected. You can sign in with it now."
    )
  })

  it("explains each refusal in plain words", () => {
    for (const result of [
      "already_connected",
      "connect_expired",
      "connect_failed",
      "identity_in_use",
      "not_available",
    ]) {
      expect(connectResultMessage(result)).not.toBeNull()
    }
  })

  it("ignores a word it does not know, or none at all", () => {
    expect(connectResultMessage(null)).toBeNull()
    expect(connectResultMessage("something-new")).toBeNull()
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
      "Something went wrong. Try again."
    )
  })
})

describe("appleConnectRequest", () => {
  it("sends the credential with the raw nonce", () => {
    expect(
      appleConnectRequest(
        { authorizationCode: "code", identityToken: "token" },
        "raw-nonce"
      )
    ).toEqual({
      authorization_code: "code",
      identity_token: "token",
      nonce: "raw-nonce",
    })
  })

  it("refuses a credential without both halves", () => {
    expect(
      appleConnectRequest(
        { authorizationCode: null, identityToken: "token" },
        "n"
      )
    ).toBeNull()
    expect(
      appleConnectRequest(
        { authorizationCode: "code", identityToken: null },
        "n"
      )
    ).toBeNull()
  })
})

describe("readConnectReturn", () => {
  it("reads the result its own state came back with", () => {
    expect(
      readConnectReturn({ connect: "connected", state: "abc" }, "abc")
    ).toBe("connected")
  })

  it("keeps a missing result as nothing to say", () => {
    expect(readConnectReturn({ state: "abc" }, "abc")).toBeNull()
  })

  it("refuses an answer another request started", () => {
    expect(() =>
      readConnectReturn({ connect: "connected", state: "other" }, "abc")
    ).toThrow("The answer did not match this request. Try connecting again.")
  })
})
