import { beforeEach, describe, expect, it, vi } from "vitest"

import * as recovery from "./conversion-recovery"

const { storage, digest } = vi.hoisted(() => ({
  storage: {
    get: vi.fn<(key: string) => Promise<string | null>>(),
    set: vi.fn<(key: string, target: string) => Promise<void>>(),
    remove: vi.fn<(key: string) => Promise<void>>(),
  },
  digest: vi.fn<(algorithm: string, value: string) => Promise<string>>(),
}))

vi.mock("expo-secure-store", () => ({
  getItemAsync: storage.get,
  setItemAsync: storage.set,
  deleteItemAsync: storage.remove,
}))
vi.mock("expo-crypto", () => ({
  CryptoDigestAlgorithm: { SHA256: "SHA-256" },
  digestStringAsync: digest,
}))

const origin = "https://example.test:8443"
const scope = ["conversion-recovery", origin, "viewer", "group", "id"] as const

beforeEach(() => {
  const stored = new Map<string, string>()
  vi.resetAllMocks()
  storage.get.mockImplementation(async (key) => stored.get(key) ?? null)
  storage.set.mockImplementation(async (key, target) => {
    stored.set(key, target)
  })
  storage.remove.mockImplementation(async (key) => {
    stored.delete(key)
  })
  digest.mockImplementation(async (_, value) => {
    const { createHash } = await import("node:crypto")
    return createHash("sha256").update(value).digest("hex")
  })
})

describe("conversion recovery persistence", () => {
  it("stores only the target and reads it after a module restart", async () => {
    expect(await recovery.beginConversionRecovery(scope, "EUR")).toBeNull()
    vi.resetModules()
    const restarted = await import("./conversion-recovery")
    expect(await restarted.readConversionRecovery(scope)).toBe("EUR")
    expect(storage.set).toHaveBeenCalledWith(
      expect.stringMatching(/^[a-zA-Z0-9._-]+$/),
      "EUR"
    )
    expect(await restarted.beginConversionRecovery(scope, "USD")).toBe("EUR")
    expect(storage.set).toHaveBeenCalledOnce()
    await restarted.clearConversionRecovery(scope)
    expect(await restarted.readConversionRecovery(scope)).toBeNull()
  })

  it("isolates origin, viewer, scope kind and scope ID", async () => {
    await recovery.beginConversionRecovery(scope, "EUR")
    for (const variant of [
      [
        "conversion-recovery",
        "https://elsewhere.test",
        "viewer",
        "group",
        "id",
      ],
      ["conversion-recovery", origin, "else", "group", "id"],
      ["conversion-recovery", origin, "viewer", "direct", "id"],
      ["conversion-recovery", origin, "viewer", "group", "other"],
    ] as const) {
      expect(await recovery.readConversionRecovery(variant)).toBeNull()
      await recovery.clearConversionRecovery(variant)
    }
    expect(await recovery.readConversionRecovery(scope)).toBe("EUR")
  })

  it("preserves read, write and delete failures for conservative handling", async () => {
    storage.get.mockRejectedValueOnce(new Error("read failed"))
    await expect(
      recovery.beginConversionRecovery(scope, "EUR")
    ).rejects.toThrow("read failed")
    expect(storage.set).not.toHaveBeenCalled()
    storage.set.mockRejectedValueOnce(new Error("write failed"))
    await expect(
      recovery.beginConversionRecovery(scope, "EUR")
    ).rejects.toThrow("write failed")
    await recovery.beginConversionRecovery(scope, "EUR")
    storage.remove.mockRejectedValueOnce(new Error("delete failed"))
    await expect(recovery.clearConversionRecovery(scope)).rejects.toThrow(
      "delete failed"
    )
    expect(await recovery.readConversionRecovery(scope)).toBe("EUR")
  })

  it("does not treat a malformed stored target as an absent marker", async () => {
    storage.get.mockResolvedValueOnce("not currency")
    await expect(
      recovery.beginConversionRecovery(scope, "EUR")
    ).rejects.toThrow()
    expect(storage.set).not.toHaveBeenCalled()
  })

  it("holds a scope lock across async work and releases it after a failure", async () => {
    const work = vi.fn()
    await expect(
      recovery.withConversionRecovery(scope, async () => {
        await recovery.withConversionRecovery([...scope], work)
        expect(work).not.toHaveBeenCalled()
        throw new Error("interrupted")
      })
    ).rejects.toThrow("interrupted")
    await recovery.withConversionRecovery(scope, work)
    expect(work).toHaveBeenCalledOnce()
  })
})
