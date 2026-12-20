import * as SecureStore from "expo-secure-store"
import { useSyncExternalStore } from "react"

const REPLAY_CONSENT_KEY = "chipin.replayConsent"

export type ReplayDestination = { host: string; token: string }

export type ReplayConsent = {
  consented: boolean
  host: string
  origin: string
  personId: string
  token: string
}

type StoredConsent = {
  host: string
  origin: string
  personId: string
  token: string
}

let current: ReplayConsent | null = null
let boundScope = ""
const listeners = new Set<() => void>()
let loadPromise: Promise<void> | null = null
// generation changes on every bind and every choice, so a slow stored read
// can never overwrite a newer decision.
let generation = 0
// Persisted writes run one at a time in the order they were chosen.
let writeChain: Promise<void> = Promise.resolve()

const emit = (): void => {
  for (const listener of listeners) {
    listener()
  }
}

const setCurrent = (next: ReplayConsent | null): void => {
  current = next
  emit()
}

const enqueueWrite = (write: () => Promise<void>): Promise<void> => {
  writeChain = writeChain.then(write).catch(() => undefined)
  return writeChain
}

const parseStored = (value: string | null): StoredConsent | null => {
  if (value === null) {
    return null
  }
  try {
    const parsed: unknown = JSON.parse(value)
    if (typeof parsed !== "object" || parsed === null) {
      return null
    }
    const { host, origin, personId, token } = parsed as {
      host?: unknown
      origin?: unknown
      personId?: unknown
      token?: unknown
    }
    if (
      typeof origin === "string" &&
      origin !== "" &&
      typeof personId === "string" &&
      personId !== "" &&
      typeof host === "string" &&
      typeof token === "string"
    ) {
      return { host, origin, personId, token }
    }
  } catch {
    return null
  }
  return null
}

// bindReplayConsentScope points consent at one server, one person and one
// telemetry destination. A record kept for any other scope, or one written
// before destinations were recorded, never opts this scope in and is
// forgotten: consent resets whenever the destination changes.
export const bindReplayConsentScope = async (
  origin: string | null,
  personId: string | null | undefined,
  destination?: ReplayDestination | null
): Promise<void> => {
  // An unknown destination (discovery has not answered yet) unbinds without
  // touching the stored record: the saved choice survives the gap and is
  // restored only when a matching destination is bound again.
  if (
    origin === null ||
    origin === "" ||
    !personId ||
    destination === null ||
    destination === undefined
  ) {
    generation += 1
    if (current !== null) {
      setCurrent(null)
    }
    boundScope = ""
    loadPromise = null
    return
  }
  const { host, token } = destination
  const scope = [origin, personId, host, token].join("\u0000")
  if (scope === boundScope && loadPromise !== null) {
    return loadPromise
  }
  boundScope = scope
  generation += 1
  const loadGeneration = generation
  setCurrent({ consented: false, host, origin, personId, token })
  loadPromise = (async () => {
    let stored: StoredConsent | null = null
    try {
      stored = parseStored(await SecureStore.getItemAsync(REPLAY_CONSENT_KEY))
    } catch {
      stored = null
    }
    if (loadGeneration !== generation || boundScope !== scope) {
      return
    }
    if (
      stored !== null &&
      stored.origin === origin &&
      stored.personId === personId &&
      stored.host === host &&
      stored.token === token
    ) {
      setCurrent({ consented: true, host, origin, personId, token })
      return
    }
    if (stored !== null) {
      await enqueueWrite(() => SecureStore.deleteItemAsync(REPLAY_CONSENT_KEY))
    }
  })()
  return loadPromise
}

export const getReplayConsent = (): ReplayConsent | null => current

// setReplayConsent records the person's own choice on this device. Turning it
// off removes the record at once; nothing here can opt a scope in by itself.
export const setReplayConsent = async (consented: boolean): Promise<void> => {
  if (current === null) {
    return
  }
  const { host, origin, personId, token } = current
  generation += 1
  setCurrent({ consented, host, origin, personId, token })
  await enqueueWrite(() =>
    consented
      ? SecureStore.setItemAsync(
          REPLAY_CONSENT_KEY,
          JSON.stringify({ host, origin, personId, token })
        )
      : SecureStore.deleteItemAsync(REPLAY_CONSENT_KEY)
  )
}

export const subscribeReplayConsent = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export const useReplayConsent = (): ReplayConsent | null =>
  useSyncExternalStore(subscribeReplayConsent, getReplayConsent, () => null)
