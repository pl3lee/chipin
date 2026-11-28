import { afterEach, describe, expect, it, vi } from "vitest"

import {
  appendRedirectParams,
  redeemHandoffCode,
  sealHandoffCode,
} from "./mobile-handoff.server"

const VERIFIER = "a".repeat(43)
const SEALED_AT = Date.parse("2026-01-01T00:00:00Z")

const codeChallengeFor = async (verifier: string) => {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(verifier)
  )

  return Buffer.from(digest).toString("base64url")
}

const sealFor = async (codeVerifier: string, sessionToken = "sess_mobile") =>
  await sealHandoffCode({
    codeChallenge: await codeChallengeFor(codeVerifier),
    sessionToken,
  })

const flipCharacter = (value: string, index: number) =>
  `${value.slice(0, index)}${value[index] === "A" ? "B" : "A"}${value.slice(index + 1)}`

const nowAt = (epochMs: number) =>
  vi.spyOn(Date, "now").mockReturnValue(epochMs)

const loadHandoff = async (expoGoRedirects: boolean) => {
  vi.stubEnv("MOBILE_EXPO_GO_REDIRECTS", expoGoRedirects ? "true" : "false")
  vi.resetModules()

  return await import("./mobile-handoff.server")
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.resetModules()
})

describe("sealHandoffCode and redeemHandoffCode", () => {
  it("round trips a handoff for the matching verifier", async () => {
    const code = await sealFor(VERIFIER)

    await expect(
      redeemHandoffCode({ code, codeVerifier: VERIFIER })
    ).resolves.toEqual({ sessionToken: "sess_mobile" })
  })

  it("rejects a verifier whose S256 challenge does not match", async () => {
    const code = await sealFor(VERIFIER)

    await expect(
      redeemHandoffCode({ code, codeVerifier: "b".repeat(43) })
    ).resolves.toBeNull()
  })

  it("rejects a verifier outside the 43 to 128 character range", async () => {
    const code = await sealFor(VERIFIER)

    await expect(
      redeemHandoffCode({ code, codeVerifier: "a".repeat(42) })
    ).resolves.toBeNull()
    await expect(
      redeemHandoffCode({ code, codeVerifier: "a".repeat(129) })
    ).resolves.toBeNull()
  })

  it("rejects an expired code", async () => {
    nowAt(SEALED_AT)
    const code = await sealFor(VERIFIER)
    nowAt(SEALED_AT + 120_000)

    await expect(
      redeemHandoffCode({ code, codeVerifier: VERIFIER })
    ).resolves.toBeNull()
  })

  it("accepts a code that has not expired yet", async () => {
    nowAt(SEALED_AT)
    const code = await sealFor(VERIFIER)
    nowAt(SEALED_AT + 119_000)

    await expect(
      redeemHandoffCode({ code, codeVerifier: VERIFIER })
    ).resolves.toEqual({ sessionToken: "sess_mobile" })
  })

  it("rejects a code with a tampered iv", async () => {
    const code = await sealFor(VERIFIER)

    await expect(
      redeemHandoffCode({
        code: flipCharacter(code, 4),
        codeVerifier: VERIFIER,
      })
    ).resolves.toBeNull()
  })

  it("rejects a code with tampered ciphertext", async () => {
    const code = await sealFor(VERIFIER)

    await expect(
      redeemHandoffCode({
        code: flipCharacter(code, Math.floor(code.length / 2)),
        codeVerifier: VERIFIER,
      })
    ).resolves.toBeNull()
  })

  it("rejects input that is not a sealed handoff", async () => {
    await expect(
      redeemHandoffCode({ code: "", codeVerifier: VERIFIER })
    ).resolves.toBeNull()
    await expect(
      redeemHandoffCode({ code: "not-a-sealed-code", codeVerifier: VERIFIER })
    ).resolves.toBeNull()
  })
})

describe("validateRedirectUri without MOBILE_EXPO_GO_REDIRECTS", () => {
  it("accepts the app scheme", async () => {
    const { validateRedirectUri } = await loadHandoff(false)

    for (const uri of [
      "chipin://auth/callback",
      "chipin:auth",
      "CHIPIN://auth/callback",
    ]) {
      expect(validateRedirectUri(uri)).toEqual({ ok: true, value: uri })
    }
  })

  it("rejects Expo Go and web schemes by default", async () => {
    const { validateRedirectUri } = await loadHandoff(false)

    for (const uri of [
      "exp://127.0.0.1:8081/--/auth/callback",
      "exps://abc123.exp.direct/--/auth/callback",
      "exp://attacker.example/--/auth/callback",
      "https://chipin.example.com/auth/callback",
      "http://localhost:3000/auth/callback",
      "javascript:alert(1)",
      "//evil.example.com",
      "chipin",
      " not a uri ",
      "",
    ]) {
      expect(validateRedirectUri(uri).ok).toBe(false)
    }
  })

  it("rejects a missing redirect_uri", async () => {
    const { validateRedirectUri } = await loadHandoff(false)

    expect(validateRedirectUri(null).ok).toBe(false)
  })

  it("drops a stored Expo Go handoff", async () => {
    const { parseStoredMobileHandoff } = await loadHandoff(false)

    expect(
      parseStoredMobileHandoff({
        appState: "app-state",
        codeChallenge: "a".repeat(43),
        redirectUri: "exp://attacker.example/--/auth",
      })
    ).toBeNull()
  })
})

describe("validateRedirectUri with MOBILE_EXPO_GO_REDIRECTS", () => {
  it("accepts Expo Go redirects", async () => {
    const { validateRedirectUri } = await loadHandoff(true)

    for (const uri of [
      "exp://127.0.0.1:8081/--/auth/callback",
      "exps://abc123.exp.direct/--/auth/callback",
      "chipin://auth/callback",
    ]) {
      expect(validateRedirectUri(uri)).toEqual({ ok: true, value: uri })
    }
  })

  it("still rejects web and opaque schemes", async () => {
    const { validateRedirectUri } = await loadHandoff(true)

    for (const uri of [
      "https://chipin.example.com/auth/callback",
      "http://localhost:3000/auth/callback",
      "javascript:alert(1)",
    ]) {
      expect(validateRedirectUri(uri).ok).toBe(false)
    }
  })

  it("keeps a stored Expo Go handoff", async () => {
    const { parseStoredMobileHandoff } = await loadHandoff(true)

    expect(
      parseStoredMobileHandoff({
        appState: "app-state",
        codeChallenge: "a".repeat(43),
        redirectUri: "exp://127.0.0.1:8081/--/auth",
      })
    ).toEqual({
      appState: "app-state",
      codeChallenge: "a".repeat(43),
      redirectUri: "exp://127.0.0.1:8081/--/auth",
    })
  })
})

describe("appendRedirectParams", () => {
  it("keeps existing query parameters and the fragment", () => {
    expect(
      appendRedirectParams("chipin://auth/callback?keep=1#frag", [
        ["code", "c"],
        ["state", "s t"],
      ])
    ).toBe("chipin://auth/callback?keep=1&code=c&state=s+t#frag")
  })
})
