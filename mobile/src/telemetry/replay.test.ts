import { beforeEach, describe, expect, it, vi } from "vitest"

const secure = vi.hoisted(() => new Map<string, string>())
const gates = vi.hoisted(() => ({
  get: null as Promise<void> | null,
  set: null as Promise<void> | null,
}))

vi.mock("expo-secure-store", () => ({
  deleteItemAsync: async (key: string) => {
    secure.delete(key)
  },
  getItemAsync: async (key: string) => {
    if (gates.get !== null) {
      await gates.get
    }
    return secure.get(key) ?? null
  },
  setItemAsync: async (key: string, value: string) => {
    if (gates.set !== null) {
      await gates.set
    }
    secure.set(key, value)
  },
}))

const deferred = (): { promise: Promise<void>; resolve: () => void } => {
  let resolve: () => void = () => undefined
  const promise = new Promise<void>((next) => {
    resolve = next
  })
  return { promise, resolve }
}

const DESTINATION = {
  host: "https://us.i.posthog.com",
  token: "phc_example",
}

const loadConsent = async () => {
  vi.resetModules()
  return import("./consent")
}

beforeEach(() => {
  secure.clear()
  gates.get = null
  gates.set = null
})

describe("replay consent scope", () => {
  it("defaults off and persists only an explicit opt-in for this origin and person", async () => {
    const consent = await loadConsent()
    await consent.bindReplayConsentScope(
      "https://a.example.com",
      "person-1",
      DESTINATION
    )
    expect(consent.getReplayConsent()).toEqual({
      consented: false,
      host: DESTINATION.host,
      origin: "https://a.example.com",
      personId: "person-1",
      token: DESTINATION.token,
    })

    await consent.setReplayConsent(true)

    expect(consent.getReplayConsent()?.consented).toBe(true)
    expect(JSON.parse(secure.get("chipin.replayConsent") ?? "null")).toEqual({
      host: DESTINATION.host,
      origin: "https://a.example.com",
      personId: "person-1",
      token: DESTINATION.token,
    })
  })

  it("ignores a stored consent from another server or person", async () => {
    secure.set(
      "chipin.replayConsent",
      JSON.stringify({
        origin: "https://old.example.com",
        personId: "person-1",
      })
    )
    const consent = await loadConsent()

    await consent.bindReplayConsentScope(
      "https://new.example.com",
      "person-1",
      DESTINATION
    )
    expect(consent.getReplayConsent()?.consented).toBe(false)

    await consent.bindReplayConsentScope(
      "https://new.example.com",
      "person-2",
      DESTINATION
    )
    expect(consent.getReplayConsent()?.consented).toBe(false)
  })

  it("revocation removes the stored consent at once", async () => {
    const consent = await loadConsent()
    await consent.bindReplayConsentScope(
      "https://a.example.com",
      "person-1",
      DESTINATION
    )
    await consent.setReplayConsent(true)
    await consent.setReplayConsent(false)

    expect(consent.getReplayConsent()?.consented).toBe(false)
    expect(secure.has("chipin.replayConsent")).toBe(false)
  })

  it("cannot consent before a scope is bound", async () => {
    const consent = await loadConsent()
    await consent.setReplayConsent(true)
    expect(consent.getReplayConsent()).toBeNull()
    expect(secure.has("chipin.replayConsent")).toBe(false)
  })
})

describe("isReplayRouteAllowed", () => {
  it("allows only signed-in home and the main settings surface", async () => {
    const { isReplayRouteAllowed } = await import("./replay")
    const open = { modalOpen: false, signedIn: true }
    expect(isReplayRouteAllowed("/", open)).toBe(true)
    expect(isReplayRouteAllowed("/settings", open)).toBe(true)
  })

  it("blocks every sensitive surface and signed-out states", async () => {
    const { isReplayRouteAllowed } = await import("./replay")
    const open = { modalOpen: false, signedIn: true }
    for (const path of [
      "/sign-in",
      "/connect",
      "/onboarding",
      "/expense/new",
      "/expense/123/edit",
      "/join/abc",
      "/invite-server",
      "/settings/profile",
      "/settings/delete-account",
      "/settings/agents",
      "/settle-up",
      "/group/new",
      "/expenses",
      "/friend/123",
      "",
    ]) {
      expect(isReplayRouteAllowed(path, open), path).toBe(false)
    }
    expect(
      isReplayRouteAllowed("/", { modalOpen: false, signedIn: false })
    ).toBe(false)
  })

  it("blocks while a modal sheet is open", async () => {
    const { isReplayRouteAllowed } = await import("./replay")
    expect(isReplayRouteAllowed("/", { modalOpen: true, signedIn: true })).toBe(
      false
    )
    expect(
      isReplayRouteAllowed("/settings", { modalOpen: true, signedIn: true })
    ).toBe(false)
  })
})

describe("modal counter", () => {
  it("stays open until every mounted modal closes", async () => {
    const replay = await import("./replay")
    replay.noteModalOpened()
    replay.noteModalOpened()
    expect(replay.isModalOpen()).toBe(true)
    replay.noteModalClosed()
    expect(replay.isModalOpen()).toBe(true)
    replay.noteModalClosed()
    expect(replay.isModalOpen()).toBe(false)
    replay.noteModalClosed()
    expect(replay.isModalOpen()).toBe(false)
  })
})

describe("formatSampleRate", () => {
  it("formats the operator sample as a percentage", async () => {
    const { formatSampleRate } = await import("./replay")
    expect(formatSampleRate(0.25)).toBe("25%")
    expect(formatSampleRate(1)).toBe("100%")
    expect(formatSampleRate(0.001)).toBe("0.1%")
    expect(formatSampleRate(0)).toBe("0%")
  })
})

describe("replay consent destination binding", () => {
  it("resets consent when the destination host changes", async () => {
    secure.set(
      "chipin.replayConsent",
      JSON.stringify({
        host: "https://old.example.com",
        origin: "https://a.example.com",
        personId: "person-1",
        token: DESTINATION.token,
      })
    )
    const consent = await loadConsent()
    await consent.bindReplayConsentScope(
      "https://a.example.com",
      "person-1",
      DESTINATION
    )
    expect(consent.getReplayConsent()?.consented).toBe(false)
  })

  it("resets consent when the project token changes", async () => {
    secure.set(
      "chipin.replayConsent",
      JSON.stringify({
        host: DESTINATION.host,
        origin: "https://a.example.com",
        personId: "person-1",
        token: "phc_other_project",
      })
    )
    const consent = await loadConsent()
    await consent.bindReplayConsentScope(
      "https://a.example.com",
      "person-1",
      DESTINATION
    )
    expect(consent.getReplayConsent()?.consented).toBe(false)
  })

  it("resets a legacy record that carries no destination", async () => {
    secure.set(
      "chipin.replayConsent",
      JSON.stringify({ origin: "https://a.example.com", personId: "person-1" })
    )
    const consent = await loadConsent()
    await consent.bindReplayConsentScope(
      "https://a.example.com",
      "person-1",
      DESTINATION
    )
    expect(consent.getReplayConsent()?.consented).toBe(false)
  })

  it("keeps consent only for the exact destination it was given for", async () => {
    secure.set(
      "chipin.replayConsent",
      JSON.stringify({
        host: DESTINATION.host,
        origin: "https://a.example.com",
        personId: "person-1",
        token: DESTINATION.token,
      })
    )
    const consent = await loadConsent()
    await consent.bindReplayConsentScope(
      "https://a.example.com",
      "person-1",
      DESTINATION
    )
    expect(consent.getReplayConsent()?.consented).toBe(true)
  })
})

describe("replay consent races", () => {
  it("a slow stored read cannot undo a newer opt-out", async () => {
    secure.set(
      "chipin.replayConsent",
      JSON.stringify({
        host: DESTINATION.host,
        origin: "https://a.example.com",
        personId: "person-1",
        token: DESTINATION.token,
      })
    )
    const consent = await loadConsent()
    const gate = deferred()
    gates.get = gate.promise
    const binding = consent.bindReplayConsentScope(
      "https://a.example.com",
      "person-1",
      DESTINATION
    )
    await consent.setReplayConsent(false)
    gate.resolve()
    await binding
    expect(consent.getReplayConsent()?.consented).toBe(false)
    expect(secure.has("chipin.replayConsent")).toBe(false)
  })

  it("a slow stored read cannot undo a newer opt-in", async () => {
    const consent = await loadConsent()
    const gate = deferred()
    gates.get = gate.promise
    const binding = consent.bindReplayConsentScope(
      "https://a.example.com",
      "person-1",
      DESTINATION
    )
    await consent.setReplayConsent(true)
    gate.resolve()
    await binding
    expect(consent.getReplayConsent()?.consented).toBe(true)
  })

  it("persisted writes land in the order they were chosen", async () => {
    const consent = await loadConsent()
    await consent.bindReplayConsentScope(
      "https://a.example.com",
      "person-1",
      DESTINATION
    )
    const gate = deferred()
    gates.set = gate.promise
    const optingIn = consent.setReplayConsent(true)
    const optingOut = consent.setReplayConsent(false)
    gate.resolve()
    await Promise.all([optingIn, optingOut])
    expect(consent.getReplayConsent()?.consented).toBe(false)
    expect(secure.has("chipin.replayConsent")).toBe(false)
  })
})

describe("unknown destination binding", () => {
  it("unbinds without touching the stored choice, then restores it", async () => {
    secure.set(
      "chipin.replayConsent",
      JSON.stringify({
        host: DESTINATION.host,
        origin: "https://a.example.com",
        personId: "person-1",
        token: DESTINATION.token,
      })
    )
    const consent = await loadConsent()

    await consent.bindReplayConsentScope(
      "https://a.example.com",
      "person-1",
      null
    )
    expect(consent.getReplayConsent()).toBeNull()
    expect(secure.has("chipin.replayConsent")).toBe(true)

    await consent.bindReplayConsentScope(
      "https://a.example.com",
      "person-1",
      DESTINATION
    )
    expect(consent.getReplayConsent()?.consented).toBe(true)
  })

  it("treats a missing destination as unbound even with a person", async () => {
    secure.set(
      "chipin.replayConsent",
      JSON.stringify({
        host: DESTINATION.host,
        origin: "https://a.example.com",
        personId: "person-1",
        token: DESTINATION.token,
      })
    )
    const consent = await loadConsent()
    await consent.bindReplayConsentScope("https://a.example.com", "person-1")
    expect(consent.getReplayConsent()).toBeNull()
    expect(secure.has("chipin.replayConsent")).toBe(true)
  })
})
