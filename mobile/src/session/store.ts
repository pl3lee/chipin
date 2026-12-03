import * as SecureStore from "expo-secure-store"
import type { AnalyticsTarget } from "@/analytics/target"
import { parseAnalyticsTarget } from "@/analytics/target"
import type { OnboardingDone } from "@/lib/onboarding"
import type { Discovery, DiscoveryMode, SignupMode } from "./api"
import { DiscoveryError, discoverServer, fetchLocalBypassToken } from "./api"

const ORIGIN_KEY = "chipin.origin"
const TOKEN_KEY = "chipin.sessionToken"
const MODE_KEY = "chipin.signInMode"
const SIGNUP_KEY = "chipin.signupMode"
const PROVIDERS_KEY = "chipin.authProviders"
const PENDING_INVITE_KEY = "chipin.pendingInvite"
const ONBOARDING_DONE_KEY = "chipin.onboardingDone"
const ANALYTICS_KEY = "chipin.analytics"

export type SessionPhase = "loading" | "ready" | "needs-sign-in"

export type SessionState = {
  analytics: AnalyticsTarget | null
  authProviders: string[]
  message: string | null
  notice: string | null
  onboardingDone: OnboardingDone | null
  origin: string | null
  pendingInvite: string | null
  phase: SessionPhase
  signIn: DiscoveryMode | null
  signup: SignupMode
  token: string | null
}

let state: SessionState = {
  analytics: null,
  authProviders: [],
  message: null,
  notice: null,
  onboardingDone: null,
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
  clearOnboardingDone()
  await SecureStore.deleteItemAsync(TOKEN_KEY)
  update({ token: null })
}

/** Records that this phone finished the flow for this person on this server. */
export const markOnboardingDone = (personId: string): void => {
  const { origin } = state
  if (origin === null || personId === "") {
    return
  }
  const done: OnboardingDone = { origin, personId }
  update({ onboardingDone: done })
  SecureStore.setItemAsync(ONBOARDING_DONE_KEY, JSON.stringify(done)).catch(
    () => undefined
  )
}

export const clearOnboardingDone = (): void => {
  if (state.onboardingDone === null) {
    return
  }
  update({ onboardingDone: null })
  SecureStore.deleteItemAsync(ONBOARDING_DONE_KEY).catch(() => undefined)
}

export const keepPendingInvite = (invite: string): void => {
  update({ pendingInvite: invite })
  SecureStore.setItemAsync(PENDING_INVITE_KEY, invite).catch(() => undefined)
}

export const clearPendingInvite = async (): Promise<void> => {
  update({ pendingInvite: null })
  await SecureStore.deleteItemAsync(PENDING_INVITE_KEY).catch(() => undefined)
}

// serverEpoch changes whenever the app points at another server, so a slow
// discovery answer for the previous one cannot overwrite the saved target.
let serverEpoch = 0

const persistAnalytics = (target: AnalyticsTarget | null) =>
  target === null
    ? SecureStore.deleteItemAsync(ANALYTICS_KEY)
    : SecureStore.setItemAsync(ANALYTICS_KEY, JSON.stringify(target))

export const adoptServer = async (
  origin: string,
  discovery: Discovery,
  token: string
): Promise<void> => {
  serverEpoch += 1
  await Promise.all([
    SecureStore.setItemAsync(ORIGIN_KEY, origin),
    SecureStore.setItemAsync(MODE_KEY, discovery.signIn),
    SecureStore.setItemAsync(SIGNUP_KEY, discovery.signup),
    SecureStore.setItemAsync(
      PROVIDERS_KEY,
      JSON.stringify(discovery.authProviders)
    ),
    SecureStore.setItemAsync(TOKEN_KEY, token),
    persistAnalytics(discovery.analytics),
  ])
  clearOnboardingDone()
  update({
    analytics: discovery.analytics,
    authProviders: discovery.authProviders,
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
  serverEpoch += 1
  await Promise.all([
    SecureStore.setItemAsync(ORIGIN_KEY, origin),
    SecureStore.setItemAsync(MODE_KEY, discovery.signIn),
    SecureStore.setItemAsync(SIGNUP_KEY, discovery.signup),
    SecureStore.setItemAsync(
      PROVIDERS_KEY,
      JSON.stringify(discovery.authProviders)
    ),
    SecureStore.deleteItemAsync(TOKEN_KEY),
    SecureStore.deleteItemAsync(ONBOARDING_DONE_KEY),
    persistAnalytics(discovery.analytics),
  ])
  update({
    analytics: discovery.analytics,
    authProviders: discovery.authProviders,
    message: null,
    onboardingDone: null,
    origin,
    phase: "needs-sign-in",
    signIn: discovery.signIn,
    signup: discovery.signup,
    token: null,
  })
}

export const clearServer = async (): Promise<void> => {
  serverEpoch += 1
  await Promise.all([
    SecureStore.deleteItemAsync(ORIGIN_KEY),
    SecureStore.deleteItemAsync(TOKEN_KEY),
    SecureStore.deleteItemAsync(MODE_KEY),
    SecureStore.deleteItemAsync(SIGNUP_KEY),
    SecureStore.deleteItemAsync(PROVIDERS_KEY),
    SecureStore.deleteItemAsync(PENDING_INVITE_KEY),
    SecureStore.deleteItemAsync(ONBOARDING_DONE_KEY),
    SecureStore.deleteItemAsync(ANALYTICS_KEY),
  ])
  update({
    analytics: null,
    authProviders: [],
    message: null,
    onboardingDone: null,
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

export const markAccountDeleted = async (notice: string): Promise<void> => {
  clearOnboardingDone()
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
  analytics: AnalyticsTarget | null
  authProviders: string[] | null
  mode: DiscoveryMode | null
  onboardingDone: OnboardingDone | null
  origin: string | null
  pendingInvite: string | null
  signup: SignupMode
  token: string | null
}

const readStoredProviders = (value: string | null): string[] | null => {
  if (value === null) {
    return null
  }

  try {
    const parsed: unknown = JSON.parse(value)
    return Array.isArray(parsed)
      ? parsed.filter(
          (entry): entry is string => typeof entry === "string" && entry !== ""
        )
      : null
  } catch {
    return null
  }
}

const readStoredAnalytics = (value: string | null): AnalyticsTarget | null => {
  if (value === null) {
    return null
  }

  try {
    return parseAnalyticsTarget(JSON.parse(value))
  } catch {
    return null
  }
}

const readStoredOnboardingDone = (
  value: string | null
): OnboardingDone | null => {
  if (value === null) {
    return null
  }

  try {
    const parsed: unknown = JSON.parse(value)
    if (typeof parsed !== "object" || parsed === null) {
      return null
    }
    const { origin, personId } = parsed as {
      origin?: unknown
      personId?: unknown
    }
    if (
      typeof origin === "string" &&
      origin !== "" &&
      typeof personId === "string" &&
      personId !== ""
    ) {
      return { origin, personId }
    }
  } catch {
    return null
  }

  return null
}

const readStoredSession = async (): Promise<StoredSession> => {
  const [
    origin,
    token,
    mode,
    signup,
    providers,
    pendingInvite,
    onboardingDone,
    analytics,
  ] = await Promise.all([
    SecureStore.getItemAsync(ORIGIN_KEY),
    SecureStore.getItemAsync(TOKEN_KEY),
    SecureStore.getItemAsync(MODE_KEY),
    SecureStore.getItemAsync(SIGNUP_KEY),
    SecureStore.getItemAsync(PROVIDERS_KEY),
    SecureStore.getItemAsync(PENDING_INVITE_KEY),
    SecureStore.getItemAsync(ONBOARDING_DONE_KEY),
    SecureStore.getItemAsync(ANALYTICS_KEY),
  ])

  return {
    analytics: readStoredAnalytics(analytics),
    authProviders: readStoredProviders(providers),
    mode: mode === "google" || mode === "local-bypass" ? mode : null,
    onboardingDone: readStoredOnboardingDone(onboardingDone),
    origin,
    pendingInvite,
    signup: signup === "invited" ? "invited" : "open",
    token,
  }
}

// refreshAnalytics re-reads the target on a launch that already has a
// session, so an installation that upgrades to this build starts reporting and
// a server that turns PostHog off stops it, both without a new sign-in. A
// server that cannot be reached keeps the last answer and the next launch
// tries again.
const refreshAnalytics = async (stored: StoredSession): Promise<void> => {
  if (!stored.origin) {
    return
  }

  const epoch = serverEpoch
  const current = () => epoch === serverEpoch && state.origin === stored.origin
  try {
    const discovery = await discoverServer(stored.origin)
    if (!current()) {
      return
    }
    await persistAnalytics(discovery.analytics)
    if (current()) {
      update({ analytics: discovery.analytics })
    }
  } catch {
    // Offline or an older server: keep the saved target until it answers.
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
    analytics: stored.analytics,
    authProviders: stored.authProviders ?? [],
    onboardingDone:
      stored.onboardingDone?.origin === stored.origin
        ? stored.onboardingDone
        : null,
    origin: stored.origin,
    pendingInvite: state.pendingInvite ?? stored.pendingInvite,
    signIn: stored.mode,
    signup: stored.signup,
    token: stored.token,
  })

  if (stored.token) {
    markReady()
    await refreshAnalytics(stored)
    return
  }

  let mode = stored.mode
  // A session saved by an earlier version has no provider list yet, and the
  // sign-in screen needs it to know whether to offer Sign in with Apple.
  if (!mode || stored.authProviders === null) {
    try {
      const discovery = await discoverServer(stored.origin)
      mode = discovery.signIn
      await Promise.all([
        SecureStore.setItemAsync(MODE_KEY, discovery.signIn),
        SecureStore.setItemAsync(SIGNUP_KEY, discovery.signup),
        SecureStore.setItemAsync(
          PROVIDERS_KEY,
          JSON.stringify(discovery.authProviders)
        ),
        persistAnalytics(discovery.analytics),
      ])
      update({
        analytics: discovery.analytics,
        authProviders: discovery.authProviders,
        signIn: discovery.signIn,
        signup: discovery.signup,
      })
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
