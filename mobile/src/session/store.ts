import * as SecureStore from "expo-secure-store"
import type { DiscoveryMode } from "./api"
import { DiscoveryError, discoverServer, fetchLocalBypassToken } from "./api"

const ORIGIN_KEY = "chipin.origin"
const TOKEN_KEY = "chipin.sessionToken"
const MODE_KEY = "chipin.signInMode"

export type SessionPhase = "loading" | "ready" | "needs-sign-in"

export type SessionState = {
  message: string | null
  origin: string | null
  phase: SessionPhase
  signIn: DiscoveryMode | null
  token: string | null
}

let state: SessionState = {
  message: null,
  origin: null,
  phase: "loading",
  signIn: null,
  token: null,
}

const listeners = new Set<() => void>()

export const getSession = (): SessionState => state

export const subscribeSession = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

const update = (patch: Partial<SessionState>) => {
  state = { ...state, ...patch }
  for (const listener of listeners) {
    listener()
  }
}

export const getSessionOrigin = (): string | null => state.origin

export const getSessionToken = (): string | null => state.token

export const describeSessionError = (error: unknown): string => {
  if (error instanceof DiscoveryError) {
    return error.message
  }
  if (error instanceof Error && error.message !== "") {
    return error.message
  }
  return "Something went wrong. Try again."
}

export const persistToken = async (token: string): Promise<void> => {
  await SecureStore.setItemAsync(TOKEN_KEY, token)
  update({ token })
}

export const clearToken = async (): Promise<void> => {
  await SecureStore.deleteItemAsync(TOKEN_KEY)
  update({ token: null })
}

export const adoptServer = async (
  origin: string,
  signIn: DiscoveryMode,
  token: string
): Promise<void> => {
  await Promise.all([
    SecureStore.setItemAsync(ORIGIN_KEY, origin),
    SecureStore.setItemAsync(MODE_KEY, signIn),
    SecureStore.setItemAsync(TOKEN_KEY, token),
  ])
  update({
    message: null,
    origin,
    phase: "ready",
    signIn,
    token,
  })
}

export const adoptServerForSignIn = async (
  origin: string,
  signIn: DiscoveryMode
): Promise<void> => {
  await Promise.all([
    SecureStore.setItemAsync(ORIGIN_KEY, origin),
    SecureStore.setItemAsync(MODE_KEY, signIn),
    SecureStore.deleteItemAsync(TOKEN_KEY),
  ])
  update({
    message: null,
    origin,
    phase: "needs-sign-in",
    signIn,
    token: null,
  })
}

export const clearServer = async (): Promise<void> => {
  await Promise.all([
    SecureStore.deleteItemAsync(ORIGIN_KEY),
    SecureStore.deleteItemAsync(TOKEN_KEY),
    SecureStore.deleteItemAsync(MODE_KEY),
  ])
  update({
    message: null,
    origin: null,
    phase: "ready",
    signIn: null,
    token: null,
  })
}

export const markNeedsSignIn = (
  patch: {
    message?: string | null
    phase?: SessionPhase
    signIn?: DiscoveryMode | null
  } = {}
) => {
  update({ phase: "needs-sign-in", ...patch })
}

export const markReady = (patch: Partial<SessionState> = {}) => {
  update({ message: null, phase: "ready", ...patch })
}

export const bootstrapLocalSession = async (origin: string): Promise<void> => {
  try {
    const token = await fetchLocalBypassToken(origin)
    await SecureStore.setItemAsync(TOKEN_KEY, token)
    markReady({ message: null, token })
  } catch (error) {
    markNeedsSignIn({ message: describeSessionError(error) })
  }
}

let hydratePromise: Promise<void> | null = null

const readStoredSession = async (): Promise<{
  mode: DiscoveryMode | null
  origin: string | null
  token: string | null
}> => {
  const [origin, token, mode] = await Promise.all([
    SecureStore.getItemAsync(ORIGIN_KEY),
    SecureStore.getItemAsync(TOKEN_KEY),
    SecureStore.getItemAsync(MODE_KEY),
  ])

  return {
    mode: mode === "google" || mode === "local-bypass" ? mode : null,
    origin,
    token,
  }
}

const hydrate = async (): Promise<void> => {
  update({ message: null, phase: "loading" })

  let stored: {
    mode: DiscoveryMode | null
    origin: string | null
    token: string | null
  }
  try {
    stored = await readStoredSession()
  } catch {
    markNeedsSignIn({ message: "Could not read this device's saved session." })
    return
  }

  if (!stored.origin) {
    markReady()
    return
  }

  update({ origin: stored.origin, signIn: stored.mode, token: stored.token })

  if (stored.token) {
    markReady()
    return
  }

  let mode = stored.mode
  if (!mode) {
    try {
      mode = (await discoverServer(stored.origin)).signIn
      await SecureStore.setItemAsync(MODE_KEY, mode)
      update({ signIn: mode })
    } catch (error) {
      markNeedsSignIn({ message: describeSessionError(error) })
      return
    }
  }

  if (mode === "local-bypass") {
    await bootstrapLocalSession(stored.origin)
    return
  }

  update({ signIn: mode })
  markNeedsSignIn()
}

export const hydrateSession = (): Promise<void> => {
  hydratePromise ??= hydrate().catch(() => {
    markNeedsSignIn({ message: "Something went wrong. Try again." })
  })
  return hydratePromise
}
