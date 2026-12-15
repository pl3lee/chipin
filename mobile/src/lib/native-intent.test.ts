import { beforeEach, describe, expect, it, vi } from "vitest"

const secure = vi.hoisted(() => new Map<string, string>())

vi.mock("expo-secure-store", () => ({
  deleteItemAsync: async (key: string) => {
    secure.delete(key)
  },
  getItemAsync: async (key: string) => secure.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => {
    secure.set(key, value)
  },
}))

vi.mock("@/session/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/session/api")>()),
  discoverServer: async () => {
    throw new Error("The intent does not reach a server.")
  },
}))

const ownOrigin = "https://chipin.example.com"
const discovery = {
  telemetry: null,
  authProviders: ["google"],
  service: "chipin" as const,
  signIn: "google" as const,
  signup: "open" as const,
}

type Row = {
  expected: string
  name: string
  path: string
  pendingInvite: { pasted: string | null; token: string } | null
  session: "cold-start" | "signed-in"
}

const rows: Row[] = [
  {
    expected:
      "/invite-server?origin=https%3A%2F%2Fother.example.com&token=abc123",
    name: "sends another server to the confirmation screen",
    path: "chipin://join/abc123?server=https%3A%2F%2Fother.example.com",
    pendingInvite: null,
    session: "cold-start",
  },
  {
    expected:
      "/invite-server?origin=https%3A%2F%2Fchipin.example.com&token=abc123",
    name: "sends this device's own server to the confirmation screen on a cold start",
    path: "chipin://join/abc123?server=https%3A%2F%2Fchipin.example.com",
    pendingInvite: null,
    session: "cold-start",
  },
  {
    expected:
      "/invite-server?origin=https%3A%2F%2Fchipin.example.com&token=abc123",
    name: "leaves the decision to the screen whatever the session says",
    path: "chipin://join/abc123?server=https%3A%2F%2Fchipin.example.com",
    pendingInvite: null,
    session: "signed-in",
  },
  {
    expected: "chipin://join/abc123",
    name: "drops a value that is not an address",
    path: "chipin://join/abc123?server=not%20an%20address",
    pendingInvite: null,
    session: "signed-in",
  },
  {
    expected: "chipin://join/abc123",
    name: "passes a link without a server through",
    path: "chipin://join/abc123",
    pendingInvite: null,
    session: "signed-in",
  },
  {
    expected: "/",
    name: "keeps a link without a server for sign-in",
    path: "chipin://join/abc123",
    pendingInvite: { pasted: null, token: "abc123" },
    session: "cold-start",
  },
]

type Intent = {
  redirectSystemPath: (event: { initial: boolean; path: string }) => string
}

const loadIntent = async () => {
  vi.resetModules()
  const intent = (await import("@/app/+native-intent")) as Intent
  const store = await import("@/session/store")
  return { intent, store }
}

beforeEach(() => {
  secure.clear()
})

describe("dismissed invite links", () => {
  const otherOrigin = "https://other.example.com"
  const dismissedPath =
    "chipin://join/abc123?server=https%3A%2F%2Fother.example.com"

  it("sends a cancelled invite redelivered on a cold start home", async () => {
    const { intent, store } = await loadIntent()
    await store.adoptServer(ownOrigin, discovery, "session-token")
    store.dismissInviteLink(otherOrigin, "abc123")

    expect(
      intent.redirectSystemPath({ initial: true, path: dismissedPath })
    ).toBe("/")
  })

  it("shows a cancelled invite again when the link is tapped while running", async () => {
    const { intent, store } = await loadIntent()
    await store.adoptServer(ownOrigin, discovery, "session-token")
    store.dismissInviteLink(otherOrigin, "abc123")

    expect(
      intent.redirectSystemPath({ initial: false, path: dismissedPath })
    ).toBe("/invite-server?origin=https%3A%2F%2Fother.example.com&token=abc123")
    expect(store.isInviteLinkDismissed(otherOrigin, "abc123")).toBe(false)
  })

  it("keeps a dismissal across sign-out, account deletion and server change", async () => {
    const { store } = await loadIntent()
    await store.adoptServer(ownOrigin, discovery, "session-token")
    store.dismissInviteLink(otherOrigin, "abc123")

    await store.clearToken()
    await store.markAccountDeleted("Account deleted.")
    await store.clearServer()

    expect(store.isInviteLinkDismissed(otherOrigin, "abc123")).toBe(true)
    expect(JSON.parse(secure.get("chipin.dismissedInvites") ?? "[]")).toEqual([
      `${otherOrigin}|abc123`,
    ])
  })
})

describe("redirectSystemPath", () => {
  it.each(rows)("$name", async ({ expected, path, pendingInvite, session }) => {
    const { intent, store } = await loadIntent()
    if (session === "signed-in") {
      await store.adoptServer(ownOrigin, discovery, "session-token")
    }

    expect(intent.redirectSystemPath({ initial: true, path })).toBe(expected)
    expect(store.getSession().pendingInvite).toEqual(pendingInvite)
  })
})
