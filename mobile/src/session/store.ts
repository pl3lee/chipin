import { friendlyErrorMessage } from "@chipin/core/errors"
import type { Telemetry } from "@chipin/core/telemetry"
import * as SecureStore from "expo-secure-store"
import {
  type OnboardingDone,
  resetOpenedPushPaths,
  type SetupRecord,
  type SetupRecords,
  setupRecordKey,
} from "@/lib/onboarding"
import type { PendingPushPath } from "@/lib/push-path"
import type { Discovery, DiscoveryMode, SignupMode } from "./api"
import { DiscoveryError, discoverServer, fetchLocalBypassToken } from "./api"

const ORIGIN_KEY = "chipin.origin"
const TOKEN_KEY = "chipin.sessionToken"
const MODE_KEY = "chipin.signInMode"
const SIGNUP_KEY = "chipin.signupMode"
const PROVIDERS_KEY = "chipin.authProviders"
const PENDING_INVITE_KEY = "chipin.pendingInvite"
const DISMISSED_INVITES_KEY = "chipin.dismissedInvites"
const PENDING_PUSH_PATH_KEY = "chipin.pendingPushPath"
const ONBOARDING_DONE_KEY = "chipin.onboardingDone"
const SETUP_RECORDS_KEY = "chipin.setupRecords"
// Written by older builds for the persisted PostHog target. Current builds
// never read or write it; hydration deletes whatever an upgrade left behind.
const LEGACY_ANALYTICS_KEY = "chipin.analytics"
const LEGACY_PENDING_INVITE_PASTED_KEY = "chipin.pendingInvitePasted"

export type SessionPhase = "loading" | "ready" | "needs-sign-in"

export type SessionState = {
  dismissedInvites: string[]
  telemetry: Telemetry | null
  authProviders: string[]
  message: string | null
  notice: string | null
  onboardingDone: OnboardingDone | null
  origin: string | null
  pendingSetupSkip: boolean
  pendingInvite: PendingInvite | null
  pendingPushPath: PendingPushPath | null
  phase: SessionPhase
  setupRecords: SetupRecords
  signIn: DiscoveryMode | null
  signup: SignupMode
  token: string | null
}

let state: SessionState = {
  dismissedInvites: [],
  telemetry: null,
  authProviders: [],
  message: null,
  notice: null,
  onboardingDone: null,
  origin: null,
  pendingSetupSkip: false,
  pendingInvite: null,
  pendingPushPath: null,
  phase: "loading",
  setupRecords: {},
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

// forgetLegacyAnalytics removes the persisted target an older build left on
// this device. Telemetry destinations are never stored any more.
const forgetLegacyAnalytics = (): void => {
  void SecureStore.deleteItemAsync(LEGACY_ANALYTICS_KEY).catch(() => undefined)
  void SecureStore.deleteItemAsync(LEGACY_PENDING_INVITE_PASTED_KEY).catch(
    () => undefined
  )
}

export const getSessionToken = (): string | null => state.token

export const describeSessionError = (error: unknown): string => {
  if (error instanceof DiscoveryError) {
    return error.message
  }
  return friendlyErrorMessage(error)
}

// sessionGeneration changes only when a session starts or ends, never on a
// token rotation inside one session. Telemetry discovery answers are applied
// only while the generation they were fetched for is still current, so a new
// session (even on the same origin) can never reactivate the previous one's
// telemetry config.
let sessionGeneration = 0

export const persistToken = async (token: string): Promise<void> => {
  await SecureStore.setItemAsync(TOKEN_KEY, token)
  update({ token })
}

// persistSessionToken establishes a new signed-in session: previous telemetry
// is discarded with the old generation, and fresh discovery is fetched in
// the background without blocking sign-in.
export const persistSessionToken = async (token: string): Promise<void> => {
  sessionGeneration += 1
  await SecureStore.setItemAsync(TOKEN_KEY, token)
  update({ telemetry: null, token })
  void refreshTelemetryForCurrentSession()
}

export const clearToken = async (): Promise<void> => {
  sessionGeneration += 1
  resetOpenedPushPaths()
  clearOnboardingDone()
  await Promise.all([
    SecureStore.deleteItemAsync(TOKEN_KEY),
    SecureStore.deleteItemAsync(PENDING_INVITE_KEY),
  ])
  update({
    pendingInvite: null,
    pendingSetupSkip: false,
    telemetry: null,
    token: null,
  })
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

const persistSetupRecords = (records: SetupRecords): void => {
  SecureStore.setItemAsync(SETUP_RECORDS_KEY, JSON.stringify(records)).catch(
    () => undefined
  )
}

const updateSetupRecord = (
  personId: string,
  patch: Partial<SetupRecord>
): void => {
  const { origin } = state
  if (origin === null || personId === "") {
    return
  }
  const key = setupRecordKey(origin, personId)
  const current = state.setupRecords[key] ?? {
    aboutSaved: false,
    origin,
    personId,
    skipped: false,
  }
  const next = { ...state.setupRecords, [key]: { ...current, ...patch } }
  update({ setupRecords: next })
  persistSetupRecords(next)
}

/** Records that this person skipped setup on this server, unless About you was saved. */
export const recordSetupSkipped = (personId: string): void => {
  const { origin } = state
  if (origin === null || personId === "") {
    return
  }
  if (state.setupRecords[setupRecordKey(origin, personId)]?.aboutSaved) {
    return
  }
  updateSetupRecord(personId, { skipped: true })
}

/** Records that this person saved About you: no card, whatever a later Skip does. */
export const recordAboutSaved = (personId: string): void => {
  updateSetupRecord(personId, { aboutSaved: true, skipped: false })
}

/** Clears only this account's card record, on this server. */
export const clearSetupSkippedFor = (personId: string): void => {
  updateSetupRecord(personId, { skipped: false })
}

export const markPendingSetupSkip = (): void => {
  update({ pendingSetupSkip: true })
}

export const clearPendingSetupSkip = (): void => {
  if (state.pendingSetupSkip) {
    update({ pendingSetupSkip: false })
  }
}

export type PendingInvite = { pasted: string | null; token: string }

/** Reads the one stored pending invite; records from before the draft was kept are a bare token. */
export const parseStoredPendingInvite = (
  value: string | null
): PendingInvite | null => {
  if (value === null || value === "") {
    return null
  }
  if (!value.startsWith("{")) {
    return { pasted: null, token: value }
  }
  try {
    const parsed: unknown = JSON.parse(value)
    if (typeof parsed !== "object" || parsed === null) {
      return null
    }
    const { pasted, token } = parsed as { pasted?: unknown; token?: unknown }
    if (typeof token !== "string" || token === "") {
      return null
    }
    return { pasted: typeof pasted === "string" ? pasted : null, token }
  } catch {
    return null
  }
}

export const keepPendingInvite = (invite: PendingInvite): void => {
  update({ pendingInvite: invite })
  SecureStore.setItemAsync(PENDING_INVITE_KEY, JSON.stringify(invite)).catch(
    () => undefined
  )
}

const dismissalKey = (origin: string, token: string): string =>
  `${origin}|${token}`

const persistDismissedInvites = (keys: readonly string[]): void => {
  SecureStore.setItemAsync(DISMISSED_INVITES_KEY, JSON.stringify(keys)).catch(
    () => undefined
  )
}

/** Remembers a cross-server invite the person cancelled, on this device only: sign-out, account deletion and server changes keep the record, so the launching link cannot reopen the confirmation on a later cold start. */
export const dismissInviteLink = (origin: string, token: string): void => {
  const key = dismissalKey(origin, token)
  if (state.dismissedInvites.includes(key)) {
    return
  }
  const next = [...state.dismissedInvites, key]
  update({ dismissedInvites: next })
  persistDismissedInvites(next)
}

export const undismissInviteLink = (origin: string, token: string): void => {
  const key = dismissalKey(origin, token)
  if (!state.dismissedInvites.includes(key)) {
    return
  }
  const next = state.dismissedInvites.filter((entry) => entry !== key)
  update({ dismissedInvites: next })
  persistDismissedInvites(next)
}

export const isInviteLinkDismissed = (origin: string, token: string): boolean =>
  state.dismissedInvites.includes(dismissalKey(origin, token))

export const clearPendingInvite = async (): Promise<void> => {
  update({ pendingInvite: null })
  await SecureStore.deleteItemAsync(PENDING_INVITE_KEY).catch(() => undefined)
}

export const keepPendingPushPath = async (
  path: string,
  storedAt: number = Date.now()
): Promise<void> => {
  const pending: PendingPushPath = { path, storedAt }
  await SecureStore.setItemAsync(PENDING_PUSH_PATH_KEY, JSON.stringify(pending))
  update({ pendingPushPath: pending })
}

export const clearPendingPushPath = async (): Promise<void> => {
  update({ pendingPushPath: null })
  await SecureStore.deleteItemAsync(PENDING_PUSH_PATH_KEY).catch(
    () => undefined
  )
}

// serverEpoch changes whenever the app points at another server, so a slow
// discovery answer for the previous one cannot overwrite the saved target.
let serverEpoch = 0

// getServerEpoch identifies the current server adoption. Telemetry snapshots
// taken under an older epoch are stale and must be dropped.
export const getServerEpoch = (): number => serverEpoch

const writeTarget = (origin: string, discovery: Discovery): Promise<void>[] => [
  SecureStore.setItemAsync(ORIGIN_KEY, origin),
  SecureStore.setItemAsync(MODE_KEY, discovery.signIn),
  SecureStore.setItemAsync(SIGNUP_KEY, discovery.signup),
  SecureStore.setItemAsync(
    PROVIDERS_KEY,
    JSON.stringify(discovery.authProviders)
  ),
]

let beforeServerAdopt: (() => void) | null = null

// setBeforeServerAdopt registers the one synchronous hook that runs before
// any direct adoption points the app at another server, so telemetry stops
// for the previous server first. The provider registers stopTelemetry here.
export const setBeforeServerAdopt = (handler: (() => void) | null): void => {
  beforeServerAdopt = handler
}

// adoptServer points the app at a server. A token means the session is already
// signed in there; null leaves it at the sign-in screen.
export const adoptServer = async (
  origin: string,
  discovery: Discovery,
  token: string | null
): Promise<void> => {
  beforeServerAdopt?.()
  serverEpoch += 1
  sessionGeneration += 1
  await Promise.all([
    ...writeTarget(origin, discovery),
    token === null
      ? SecureStore.deleteItemAsync(TOKEN_KEY)
      : SecureStore.setItemAsync(TOKEN_KEY, token),
    SecureStore.deleteItemAsync(ONBOARDING_DONE_KEY),
  ])
  update({
    telemetry: discovery.telemetry,
    authProviders: discovery.authProviders,
    message: null,
    onboardingDone: null,
    origin,
    pendingSetupSkip: false,
    phase: token === null ? "needs-sign-in" : "ready",
    signIn: discovery.signIn,
    signup: discovery.signup,
    token,
  })
}

export const clearServer = async (): Promise<void> => {
  resetOpenedPushPaths()
  serverEpoch += 1
  sessionGeneration += 1
  await Promise.all([
    SecureStore.deleteItemAsync(ORIGIN_KEY),
    SecureStore.deleteItemAsync(TOKEN_KEY),
    SecureStore.deleteItemAsync(MODE_KEY),
    SecureStore.deleteItemAsync(SIGNUP_KEY),
    SecureStore.deleteItemAsync(PROVIDERS_KEY),
    SecureStore.deleteItemAsync(PENDING_INVITE_KEY),
    SecureStore.deleteItemAsync(PENDING_PUSH_PATH_KEY),
    SecureStore.deleteItemAsync(ONBOARDING_DONE_KEY),
    SecureStore.deleteItemAsync(LEGACY_ANALYTICS_KEY),
  ])
  update({
    telemetry: null,
    authProviders: [],
    message: null,
    onboardingDone: null,
    origin: null,
    pendingSetupSkip: false,
    pendingInvite: null,
    pendingPushPath: null,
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
  sessionGeneration += 1
  clearOnboardingDone()
  await Promise.all([
    SecureStore.deleteItemAsync(TOKEN_KEY),
    SecureStore.deleteItemAsync(PENDING_INVITE_KEY),
  ])
  update({
    message: null,
    notice,
    pendingInvite: null,
    pendingSetupSkip: false,
    phase: "needs-sign-in",
    telemetry: null,
    token: null,
  })
}

const bootstrapLocalSession = async (origin: string): Promise<void> => {
  try {
    await persistSessionToken(await fetchLocalBypassToken(origin))
    markReady()
  } catch (error) {
    markNeedsSignIn({ message: describeSessionError(error) })
  }
}

let hydratePromise: Promise<void> | null = null

type StoredSession = {
  authProviders: string[] | null
  dismissedInvites: string[]
  mode: DiscoveryMode | null
  onboardingDone: OnboardingDone | null
  origin: string | null
  setupRecords: SetupRecords
  pendingInvite: PendingInvite | null
  pendingPushPath: PendingPushPath | null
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

const readStoredSetupRecords = (value: string | null): SetupRecords => {
  const records: Record<string, SetupRecord> = {}
  if (value !== null) {
    try {
      const parsed: unknown = JSON.parse(value)
      if (typeof parsed === "object" && parsed !== null) {
        for (const entry of Object.values(parsed)) {
          if (typeof entry !== "object" || entry === null) {
            continue
          }
          const record = entry as Partial<SetupRecord>
          if (
            typeof record.origin === "string" &&
            record.origin !== "" &&
            typeof record.personId === "string" &&
            record.personId !== ""
          ) {
            records[setupRecordKey(record.origin, record.personId)] = {
              aboutSaved: record.aboutSaved === true,
              origin: record.origin,
              personId: record.personId,
              skipped: record.skipped === true,
            }
          }
        }
      }
    } catch {
      return {}
    }
  }
  return records
}

const readStoredPushPath = (value: string | null): PendingPushPath | null => {
  if (value === null) {
    return null
  }
  try {
    const parsed: unknown = JSON.parse(value)
    if (typeof parsed === "object" && parsed !== null) {
      const { path, storedAt } = parsed as {
        path?: unknown
        storedAt?: unknown
      }
      if (typeof path === "string" && typeof storedAt === "number") {
        return { path, storedAt }
      }
    }
  } catch {
    // A path stored by an older build has no stored time yet.
  }
  return { path: value, storedAt: 0 }
}

const readStoredDismissedInvites = (value: string | null): string[] => {
  if (value === null) {
    return []
  }
  try {
    const parsed: unknown = JSON.parse(value)
    return Array.isArray(parsed)
      ? parsed.filter(
          (entry): entry is string => typeof entry === "string" && entry !== ""
        )
      : []
  } catch {
    return []
  }
}

const readStoredSession = async (): Promise<StoredSession> => {
  const [
    origin,
    token,
    mode,
    signup,
    providers,
    pendingInvite,
    storedPushPath,
    onboardingDone,
    setupRecords,
    dismissedInvites,
  ] = await Promise.all([
    SecureStore.getItemAsync(ORIGIN_KEY),
    SecureStore.getItemAsync(TOKEN_KEY),
    SecureStore.getItemAsync(MODE_KEY),
    SecureStore.getItemAsync(SIGNUP_KEY),
    SecureStore.getItemAsync(PROVIDERS_KEY),
    SecureStore.getItemAsync(PENDING_INVITE_KEY),
    SecureStore.getItemAsync(PENDING_PUSH_PATH_KEY),
    SecureStore.getItemAsync(ONBOARDING_DONE_KEY),
    SecureStore.getItemAsync(SETUP_RECORDS_KEY),
    SecureStore.getItemAsync(DISMISSED_INVITES_KEY),
  ])

  return {
    authProviders: readStoredProviders(providers),
    dismissedInvites: readStoredDismissedInvites(dismissedInvites),
    mode: mode === "google" || mode === "local-bypass" ? mode : null,
    onboardingDone: readStoredOnboardingDone(onboardingDone),
    setupRecords: readStoredSetupRecords(setupRecords),
    origin,
    pendingInvite: parseStoredPendingInvite(pendingInvite),
    pendingPushPath: readStoredPushPath(storedPushPath),
    signup: signup === "invited" ? "invited" : "open",
    token,
  }
}

// refreshTelemetry re-reads the telemetry config on a launch that already
// has a session. Nothing is stored, so a launch that cannot reach the server
// starts with telemetry off and the next launch tries fresh discovery again.
const refreshTelemetry = async (stored: StoredSession): Promise<void> => {
  if (!stored.origin) {
    return
  }

  const epoch = serverEpoch
  const generation = sessionGeneration
  const current = () =>
    epoch === serverEpoch &&
    generation === sessionGeneration &&
    state.origin === stored.origin
  try {
    const discovery = await discoverServer(stored.origin)
    if (current()) {
      update({ telemetry: discovery.telemetry })
    }
  } catch {
    // Offline or an older server: telemetry stays off until discovery answers.
  }
}

// refreshTelemetryForCurrentSession fetches fresh discovery for the session
// that just started and applies it only if that same session on the same
// origin is still current when the answer arrives.
const refreshTelemetryForCurrentSession = async (): Promise<void> => {
  const origin = state.origin
  if (origin === null) {
    return
  }
  const epoch = serverEpoch
  const generation = sessionGeneration
  const current = () =>
    epoch === serverEpoch &&
    generation === sessionGeneration &&
    state.origin === origin &&
    state.token !== null
  try {
    const discovery = await discoverServer(origin)
    if (current()) {
      update({ telemetry: discovery.telemetry })
    }
  } catch {
    // Offline or an older server: telemetry stays off for this session.
  }
}

const hydrate = async (): Promise<void> => {
  forgetLegacyAnalytics()
  update({ message: null, notice: null, phase: "loading", telemetry: null })

  let stored: StoredSession
  try {
    stored = await readStoredSession()
  } catch {
    markNeedsSignIn({ message: "Could not read this device's saved session." })
    return
  }

  if (!stored.origin) {
    update({
      dismissedInvites: stored.dismissedInvites,
      setupRecords: stored.setupRecords,
    })
    markReady()
    return
  }

  update({
    telemetry: null,
    authProviders: stored.authProviders ?? [],
    onboardingDone:
      stored.onboardingDone?.origin === stored.origin
        ? stored.onboardingDone
        : null,
    setupRecords: stored.setupRecords,
    dismissedInvites: stored.dismissedInvites,
    origin: stored.origin,
    pendingInvite: state.pendingInvite ?? stored.pendingInvite,
    pendingPushPath: state.pendingPushPath ?? stored.pendingPushPath,
    signIn: stored.mode,
    signup: stored.signup,
    token: stored.token,
  })

  if (stored.token) {
    markReady()
    await refreshTelemetry(stored)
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
      ])
      update({
        telemetry: discovery.telemetry,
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
