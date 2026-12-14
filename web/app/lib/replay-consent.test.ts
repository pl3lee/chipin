import type { Telemetry } from "@chipin/core/telemetry"
import { describe, expect, it } from "vitest"
import {
  canIdentify,
  isReplaySurface,
  readReplayConsent,
  replayConsentKey,
  replayEligibleForSurface,
  sessionSample,
  writeReplayConsent,
} from "./replay-consent"

const config = (overrides: Partial<Telemetry> = {}): Telemetry => ({
  environment: "production",
  errors: false,
  events: false,
  logs: false,
  posthog_host: "https://eu.posthog.example",
  posthog_token: "phc_example",
  provider: "posthog",
  release: "abc123",
  replay_rate: 0.5,
  ...overrides,
})

class FakeStorage {
  values = new Map<string, string>()
  getItem(key: string): string | null {
    return this.values.get(key) ?? null
  }
  setItem(key: string, value: string): void {
    this.values.set(key, value)
  }
  removeItem(key: string): void {
    this.values.delete(key)
  }
}

describe("replay consent", () => {
  it("is scoped to origin, destination host and person", () => {
    const storage = new FakeStorage()
    const key = replayConsentKey(
      "https://app.example",
      "https://eu.posthog.example",
      "phc_example",
      "person-1"
    )
    writeReplayConsent(storage, key, true)
    expect(readReplayConsent(storage, key)).toBe(true)
    expect(
      readReplayConsent(
        storage,
        replayConsentKey(
          "https://app.example",
          "https://eu.posthog.example",
          "phc_example",
          "person-2"
        )
      )
    ).toBe(false)
    expect(
      readReplayConsent(
        storage,
        replayConsentKey(
          "https://other.example",
          "https://eu.posthog.example",
          "phc_example",
          "person-1"
        )
      )
    ).toBe(false)
    expect(
      readReplayConsent(
        storage,
        replayConsentKey(
          "https://app.example",
          "https://us.posthog.example",
          "phc_example",
          "person-1"
        )
      )
    ).toBe(false)
    writeReplayConsent(storage, key, false)
    expect(readReplayConsent(storage, key)).toBe(false)
    writeReplayConsent(storage, key, true)
    expect(
      readReplayConsent(
        storage,
        replayConsentKey(
          "https://app.example",
          "https://eu.posthog.example",
          "phc_rotated",
          "person-1"
        )
      )
    ).toBe(false)
  })
})

describe("isReplaySurface", () => {
  it("allows only signed-in home and basic settings", () => {
    expect(isReplaySurface("/app")).toBe(true)
    expect(isReplaySurface("/app/settings")).toBe(true)
    for (const path of [
      "/",
      "/app/groups",
      "/app/groups/1",
      "/app/friends",
      "/app/expenses",
      "/join/x",
      "/welcome",
      "/authorize",
      "/app/settings/extra",
    ]) {
      expect(isReplaySurface(path), path).toBe(false)
    }
  })
})

describe("surface query, hash and tab", () => {
  it("rejects agents/import tabs, other params and hashes", () => {
    expect(isReplaySurface("/app/settings", "?tab=profile")).toBe(true)
    expect(isReplaySurface("/app/settings", "?tab=agents")).toBe(false)
    expect(isReplaySurface("/app/settings", "?tab=import")).toBe(false)
    expect(isReplaySurface("/app/settings", "?connect_code=x")).toBe(false)
    expect(isReplaySurface("/app", "?x=1")).toBe(false)
    expect(isReplaySurface("/app", "", "#section")).toBe(false)
    expect(isReplaySurface("/app/settings", "?tab=profile", "#x")).toBe(false)
  })
  it("identifies only with events, errors or consent", () => {
    expect(canIdentify(config(), false)).toBe(false)
    expect(canIdentify(config(), true)).toBe(true)
    expect(canIdentify(config({ events: true }), false)).toBe(true)
    expect(canIdentify(null, true)).toBe(false)
  })
})

describe("replayEligibleForSurface", () => {
  const base = {
    consented: true,
    hasModal: false,
    pathname: "/app",
    sample: 0.1,
    signedIn: true,
  }
  it("needs consent, a signed-in person, a safe surface and no modal", () => {
    expect(replayEligibleForSurface(config(), base)).toBe(true)
    expect(
      replayEligibleForSurface(config(), { ...base, consented: false })
    ).toBe(false)
    expect(
      replayEligibleForSurface(config(), { ...base, signedIn: false })
    ).toBe(false)
    expect(
      replayEligibleForSurface(config(), { ...base, hasModal: true })
    ).toBe(false)
    expect(
      replayEligibleForSurface(config(), { ...base, pathname: "/app/groups/1" })
    ).toBe(false)
    expect(replayEligibleForSurface(null, base)).toBe(false)
    expect(replayEligibleForSurface(config({ replay_rate: 0 }), base)).toBe(
      false
    )
    expect(replayEligibleForSurface(config(), { ...base, sample: 0.9 })).toBe(
      false
    )
  })
})

describe("sessionSample", () => {
  it("samples once per store and key", () => {
    const storage = new FakeStorage()
    const first = sessionSample(storage, "k", () => 0.25)
    const second = sessionSample(storage, "k", () => 0.9)
    expect(first).toBe(0.25)
    expect(second).toBe(0.25)
    expect(sessionSample(storage, "other", () => 0.9)).toBe(0.9)
  })
  it("fails closed when storage throws or is absent", () => {
    const throwing = {
      getItem: () => {
        throw new Error("blocked")
      },
      removeItem: () => undefined,
      setItem: () => undefined,
    }
    expect(sessionSample(throwing, "k", () => 0.1)).toBe(1)
    expect(sessionSample(null, "k", () => 0.1)).toBe(1)
  })
})
