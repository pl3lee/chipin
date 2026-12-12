import { beforeEach, describe, expect, it, vi } from "vitest"

import { DELETED_ACCOUNT_NOTICE } from "@/lib/account-delete"

import type { Discovery } from "./api"

const secure = vi.hoisted(() => new Map<string, string>())
const push = vi.hoisted(() => ({ forget: vi.fn(), remove: vi.fn() }))

vi.mock("expo-secure-store", () => ({
  deleteItemAsync: async (key: string) => {
    secure.delete(key)
  },
  getItemAsync: async (key: string) => secure.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => {
    secure.set(key, value)
  },
}))

vi.mock("@/notifications/push-devices", () => ({
  forgetPushDevice: push.forget,
  removePushDevice: push.remove,
}))

const load = async () => {
  vi.resetModules()
  const lifecycle = await import("./lifecycle")
  const store = await import("./store")
  return { lifecycle, store }
}

const deferred = () => {
  let resolve: () => void = () => undefined
  const promise = new Promise<void>((next) => {
    resolve = next
  })
  return { promise, resolve }
}

const origin = "https://chipin.example.com"
const discovery: Discovery = {
  analytics: null,
  authProviders: ["google"],
  service: "chipin",
  signIn: "google",
  signup: "open",
}

beforeEach(() => {
  secure.clear()
  push.forget.mockReset()
  push.remove.mockReset()
})

describe("endSession", () => {
  it("ends in the deleted-account phase after an expired teardown that is still running", async () => {
    const { lifecycle, store } = await load()
    await store.adoptServer(origin, discovery, "session-token")
    const gate = deferred()
    push.forget.mockReturnValueOnce(gate.promise)

    const expired = lifecycle.endSession("expired")
    const deleted = lifecycle.endSession("account-deleted")
    gate.resolve()
    await Promise.all([expired, deleted])

    expect(store.getSession().phase).toBe("needs-sign-in")
    expect(store.getSession().notice).toBe(DELETED_ACCOUNT_NOTICE)
    expect(store.getSession().token).toBeNull()
  })
})
