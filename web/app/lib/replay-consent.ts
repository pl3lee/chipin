import { replayEligible, type Telemetry } from "@chipin/core/telemetry"

export const REPLAY_CONSENT_EVENT = "chipin:replay-consent-changed"
const SAMPLE_KEY = "chipin_replay_sample"

export type KeyValueStorage = {
  getItem: (key: string) => string | null
  removeItem: (key: string) => void
  setItem: (key: string, value: string) => void
}

export const replayConsentKey = (
  origin: string,
  host: string,
  token: string,
  personId: string
): string => `chipin_replay_consent:${origin}|${host}|${token}|${personId}`

export const readReplayConsent = (
  storage: KeyValueStorage | null | undefined,
  key: string
): boolean => {
  try {
    return storage?.getItem(key) === "1"
  } catch {
    return false
  }
}

export const writeReplayConsent = (
  storage: KeyValueStorage | null | undefined,
  key: string,
  granted: boolean
): boolean => {
  try {
    if (granted) {
      storage?.setItem(key, "1")
      return readReplayConsent(storage, key)
    }
    storage?.removeItem(key)
    return !readReplayConsent(storage, key)
  } catch {
    return false
  }
}

export const isReplaySurface = (
  pathname: string,
  search = "",
  hash = ""
): boolean => {
  if (hash !== "") {
    return false
  }
  const params = new URLSearchParams(search)
  if (pathname === "/app") {
    return [...params.keys()].length === 0
  }
  if (pathname === "/app/settings") {
    const keys = [...params.keys()]
    if (keys.length === 0) {
      return true
    }
    return keys.length === 1 && params.get("tab") === "profile"
  }
  return false
}

export type ReplaySurfaceInput = {
  consented: boolean
  hasModal: boolean
  hash?: string
  pathname: string
  sample: number
  search?: string
  signedIn: boolean
}

export const replayEligibleForSurface = (
  config: Telemetry | null,
  input: ReplaySurfaceInput
): boolean =>
  input.signedIn &&
  !input.hasModal &&
  isReplaySurface(input.pathname, input.search ?? "", input.hash ?? "") &&
  replayEligible(config, input.consented, input.sample)

export const canIdentify = (
  config: Telemetry | null,
  consented: boolean
): boolean =>
  config !== null &&
  config.provider === "posthog" &&
  (config.events || config.errors || consented)

// A sample of 1 is outside [0,1) and never eligible: storage failures and
// unavailable stores fail closed.
export const sessionSample = (
  storage: KeyValueStorage | null | undefined,
  key: string = SAMPLE_KEY,
  random: () => number = Math.random
): number => {
  if (storage === null || storage === undefined) {
    return 1
  }
  try {
    const stored = storage.getItem(key)
    if (stored !== null && stored !== undefined) {
      const parsed = Number(stored)
      if (Number.isFinite(parsed) && parsed >= 0 && parsed < 1) {
        return parsed
      }
    }
    const sample = random()
    if (!Number.isFinite(sample) || sample < 0 || sample >= 1) {
      return 1
    }
    storage.setItem(key, String(sample))
    return sample
  } catch {
    return 1
  }
}

export const hasOpenModal = (doc: Document): boolean =>
  doc.querySelector('[role="dialog"], dialog[open]') !== null
