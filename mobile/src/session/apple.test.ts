import { describe, expect, it } from "vitest"

import {
  appleSignInRequest,
  isAppleSignInCancellation,
  readAppleSession,
} from "./apple"

const credential = {
  authorizationCode: "authorization-code",
  fullName: { familyName: "Lovelace", givenName: "Ada" },
  identityToken: "identity-token",
}

describe("appleSignInRequest", () => {
  it("sends the tokens, the raw nonce and the name Apple shared", () => {
    expect(appleSignInRequest(credential, "raw-nonce")).toEqual({
      authorization_code: "authorization-code",
      identity_token: "identity-token",
      name: "Ada Lovelace",
      nonce: "raw-nonce",
    })
  })

  it("leaves the name out when Apple shares none after the first sign-in", () => {
    expect(
      appleSignInRequest({ ...credential, fullName: null }, "raw-nonce")
    ).toEqual({
      authorization_code: "authorization-code",
      identity_token: "identity-token",
      nonce: "raw-nonce",
    })
  })

  it("carries the group invite the person followed", () => {
    expect(appleSignInRequest(credential, "raw-nonce", "invite-token")).toEqual(
      {
        authorization_code: "authorization-code",
        identity_token: "identity-token",
        invite: "invite-token",
        name: "Ada Lovelace",
        nonce: "raw-nonce",
      }
    )
  })

  it("keeps a single name Apple shared", () => {
    expect(
      appleSignInRequest(
        { ...credential, fullName: { familyName: null, givenName: "Ada" } },
        "raw-nonce"
      )?.name
    ).toBe("Ada")
  })

  it("refuses a credential without the code or token to verify", () => {
    expect(
      appleSignInRequest({ ...credential, identityToken: null }, "raw-nonce")
    ).toBeNull()
    expect(
      appleSignInRequest({ ...credential, authorizationCode: "" }, "raw-nonce")
    ).toBeNull()
  })
})

const answer = (body: unknown, status = 200): Response =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), {
    headers: { "Content-Type": "application/json" },
    status,
  })

describe("readAppleSession", () => {
  it("takes the session token the server issued", async () => {
    expect(
      await readAppleSession(answer({ session_token: "session" }))
    ).toEqual({ outcome: "session", token: "session" })
  })

  it("reports an invite-only server that refused a stranger", async () => {
    expect(
      await readAppleSession(answer({ error: "signup_closed" }, 403))
    ).toEqual({ outcome: "signup-closed" })
  })

  it("reports a server that refused the sign-in for another reason", async () => {
    expect(await readAppleSession(answer({}, 401))).toEqual({
      outcome: "failed",
    })
  })

  it("reports a server answer without a session", async () => {
    expect(await readAppleSession(answer({}))).toEqual({ outcome: "failed" })
    expect(await readAppleSession(answer({ session_token: "" }))).toEqual({
      outcome: "failed",
    })
    expect(await readAppleSession(answer("not json"))).toEqual({
      outcome: "failed",
    })
  })
})

describe("isAppleSignInCancellation", () => {
  it("recognizes the sheet's cancellation", () => {
    expect(isAppleSignInCancellation({ code: "ERR_REQUEST_CANCELED" })).toBe(
      true
    )
    expect(isAppleSignInCancellation({ code: "ERR_INVALID_RESPONSE" })).toBe(
      false
    )
    expect(isAppleSignInCancellation(new Error("boom"))).toBe(false)
    expect(isAppleSignInCancellation(null)).toBe(false)
  })
})
