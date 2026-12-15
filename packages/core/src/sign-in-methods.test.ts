import { describe, expect, it } from "vitest"

import {
  disconnectSignInMethodDescription,
  disconnectSignInMethodTitle,
  onlySignInMethodReason,
  resolveSignInConnectUrl,
  SIGN_IN_BROWSER_OPEN_FAILED_MESSAGE,
  signInConnectUnavailableMessage,
  signInProviderLabel,
} from "./sign-in-methods"

describe("resolveSignInConnectUrl", () => {
  it("keeps an https start URL on this server", () => {
    expect(
      resolveSignInConnectUrl(
        "https://accounts.google.com/o/oauth2/auth?client_id=example",
        "https://chipin.example.com"
      )
    ).toBe("https://accounts.google.com/o/oauth2/auth?client_id=example")
  })

  it("keeps a relative start URL on the server origin", () => {
    expect(
      resolveSignInConnectUrl(
        "/v1/auth/google/start?state=abc",
        "https://chipin.example.com"
      )
    ).toBe("https://chipin.example.com/v1/auth/google/start?state=abc")
  })

  it("keeps http for a local server", () => {
    expect(
      resolveSignInConnectUrl(
        "http://127.0.0.1:8080/v1/auth/google/start",
        "http://127.0.0.1:8080"
      )
    ).toBe("http://127.0.0.1:8080/v1/auth/google/start")
  })

  it("refuses a non-http start URL a misconfigured server returned", () => {
    expect(
      resolveSignInConnectUrl(
        "chipin://auth/apple?state=abc",
        "https://chipin.example.com"
      )
    ).toBeNull()
  })

  it("refuses javascript and data URLs", () => {
    expect(
      resolveSignInConnectUrl(
        "javascript:alert(1)",
        "https://chipin.example.com"
      )
    ).toBeNull()
    expect(
      resolveSignInConnectUrl(
        "data:text/html,hello",
        "https://chipin.example.com"
      )
    ).toBeNull()
  })

  it("refuses a start URL that cannot be resolved", () => {
    expect(resolveSignInConnectUrl("://nope", "")).toBeNull()
    expect(resolveSignInConnectUrl("/relative-only", "")).toBeNull()
  })
})

describe("sign-in method copy", () => {
  it("names the providers", () => {
    expect(signInProviderLabel("google")).toBe("Google")
    expect(signInProviderLabel("apple")).toBe("Apple")
    expect(signInProviderLabel("github")).toBe("github")
  })

  it("says when no browser could be opened on this phone", () => {
    expect(SIGN_IN_BROWSER_OPEN_FAILED_MESSAGE).toBe(
      "Could not open a browser on this phone. Try again."
    )
  })

  it("names the provider in the only-method reason", () => {
    expect(onlySignInMethodReason("google")).toBe(
      "Connect another method before you can disconnect Google."
    )
    expect(onlySignInMethodReason("apple")).toBe(
      "Connect another method before you can disconnect Apple."
    )
  })

  it("names the provider in the disconnect title", () => {
    expect(disconnectSignInMethodTitle("google")).toBe("Disconnect Google?")
  })

  it("speaks of other methods only when another method is connected", () => {
    expect(disconnectSignInMethodDescription(2)).toContain("other methods")
    expect(disconnectSignInMethodDescription(1)).not.toContain("other")
  })

  it("names the provider when its sign-in cannot start", () => {
    expect(signInConnectUnavailableMessage("apple")).toBe(
      "Apple sign-in is not set up on this server."
    )
    expect(signInConnectUnavailableMessage("google")).toBe(
      "Google sign-in is not set up on this server."
    )
  })
})
