import * as SecureStore from "expo-secure-store"
import type { Discovery, DiscoveryMode, SignupMode } from "./api"
import { DiscoveryError, discoverServer, fetchLocalBypassToken } from "./api"

const ORIGIN_KEY = "chipin.origin"
const TOKEN_KEY = "chipin.sessionToken"
const MODE_KEY = "chipin.signInMode"
const SIGNUP_KEY = "chipin.signupMode"
const PENDING_INVITE_KEY = "chipin.pendingInvite"

export type SessionPhase = "loading" | "ready" | "needs-sign-in"

export type SessionState = {
  message: string | null
  notice: string | null
  origin: string | null
  pendingInvite: string | null
  phase: SessionPhase
  signIn: DiscoveryMode | null
  signup: SignupMode
  token: string | null
}

let state: SessionState = {
  message: null,
  notice: null,
  origin: null,
  pendingInvite: null,
  phase: "loading",
  signIn: null,
  signup: "open",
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

export const keepPendingInvite = (invite: string): void => {
  update({ pendingInvite: invite })
  SecureStore.setItemAsync(PENDING_INVITE_KEY, invite).catch(() => undefined)
}

export const clearPendingInvite = async (): Promise<void> => {
  update({ pendingInvite: null })
  await SecureStore.deleteItemAsync(PENDING_INVITE_KEY).catch(() => undefined)
}

export const adoptServer = async (
  origin: string,
  discovery: Discovery,
  token: string
): Promise<void> => {
  await Promise.all([
    SecureStore.setItemAsync(ORIGIN_KEY, origin),
    SecureStore.setItemAsync(MODE_KEY, discovery.signIn),
    SecureStore.setItemAsync(SIGNUP_KEY, discovery.signup),
    SecureStore.setItemAsync(TOKEN_KEY, token),
  ])
  update({
    message: null,
    origin,
    phase: "ready",
    signIn: discovery.signIn,
    signup: discovery.signup,
    token,
  })
}

export const adoptServerForSignIn = async (
  origin: string,
  discovery: Discovery
): Promise<void> => {
  await Promise.all([
    SecureStore.setItemAsync(ORIGIN_KEY, origin),
    SecureStore.setItemAsync(MODE_KEY, discovery.signIn),
    SecureStore.setItemAsync(SIGNUP_KEY, discovery.signup),
    SecureStore.deleteItemAsync(TOKEN_KEY),
  ])
  update({
    message: null,
    origin,
    phase: "needs-sign-in",
    signIn: discovery.signIn,
    signup: discovery.signup,
    token: null,
  })
}

export const clearServer = async (): Promise<void> => {
  await Promise.all([
    SecureStore.deleteItemAsync(ORIGIN_KEY),
    SecureStore.deleteItemAsync(TOKEN_KEY),
    SecureStore.deleteItemAsync(MODE_KEY),
    SecureStore.deleteItemAsync(SIGNUP_KEY),
    SecureStore.deleteItemAsync(PENDING_INVITE_KEY),
  ])
  update({
    message: null,
    origin: null,
    pendingInvite: null,
    phase: "ready",
    signIn: null,
    signup: "open",
    token: null,
  })
}

export const markNeedsSignIn = (
  patch: {
    message?: string | null
    notice?: string | null
    phase?: SessionPhase
    signIn?: DiscoveryMode | null
  } = {}
) => {
  update({ notice: null, phase: "needs-sign-in", ...patch })
}

export const markReady = (patch: Partial<SessionState> = {}) => {
  update({ message: null, notice: null, phase: "ready", ...patch })
}

// markAccountDeleted signs this device out after the person deleted their
// account on the server. The token is worthless, so it is dropped and the
// sign-in screen carries the one-line notice.
export const markAccountDeleted = async (notice: string): Promise<void> => {
  await SecureStore.deleteItemAsync(TOKEN_KEY)
  update({
    message: null,
    notice,
    phase: "needs-sign-in",
    token: null,
  })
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

type StoredSession = {
  mode: DiscoveryMode | null
  origin: string | null
  pendingInvite: string | null
  signup: SignupMode
  token: string | null
}

const readStoredSession = async (): Promise<StoredSession> => {
  const [origin, token, mode, signup, pendingInvite] = await Promise.all([
    SecureStore.getItemAsync(ORIGIN_KEY),
    SecureStore.getItemAsync(TOKEN_KEY),
    SecureStore.getItemAsync(MODE_KEY),
    SecureStore.getItemAsync(SIGNUP_KEY),
    SecureStore.getItemAsync(PENDING_INVITE_KEY),
  ])

  return {
    mode: mode === "google" || mode === "local-bypass" ? mode : null,
    origin,
    pendingInvite,
    signup: signup === "invited" ? "invited" : "open",
    token,
  }
}

const hydrate = async (): Promise<void> => {
  update({ message: null, notice: null, phase: "loading" })

  let stored: StoredSession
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

  update({
    origin: stored.origin,
    pendingInvite: state.pendingInvite ?? stored.pendingInvite,
    signIn: stored.mode,
    signup: stored.signup,
    token: stored.token,
  })

  if (stored.token) {
    markReady()
    return
  }

  let mode = stored.mode
  if (!mode) {
    try {
      const discovery = await discoverServer(stored.origin)
      mode = discovery.signIn
      await Promise.all([
        SecureStore.setItemAsync(MODE_KEY, discovery.signIn),
        SecureStore.setItemAsync(SIGNUP_KEY, discovery.signup),
      ])
      update({ signIn: discovery.signIn, signup: discovery.signup })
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
