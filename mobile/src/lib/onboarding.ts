import { addFriendQuery } from "@chipin/core/first-run"

import type { OnboardingTarget } from "./onboarding-target"
import { type PendingPushPath, pushPathMatches } from "./push-path"
import type { PushPermissionState } from "./push-permission"

export type { OnboardingTarget } from "./onboarding-target"

export type OnboardingIntroPage = {
  body: string
  icon: "cash-outline" | "git-compare-outline" | "globe-outline"
  title: string
}

export const ONBOARDING_INTRO_PAGES: readonly OnboardingIntroPage[] = [
  {
    body: "Log what you paid, choose who shared it, and ChipIn keeps the running balance.",
    icon: "git-compare-outline",
    title: "Split anything",
  },
  {
    body: "See who owes whom in each group, then record the payment when someone sends it.",
    icon: "cash-outline",
    title: "Settle up",
  },
  {
    body: "Every amount keeps its own currency. ChipIn converts at a rate you can see and undo.",
    icon: "globe-outline",
    title: "Every currency",
  },
]

/** A flow this phone finished before the server answered. */
export type OnboardingDone = { origin: string; personId: string }

export type OnboardingMe = { id: string; needs_onboarding?: boolean }

/** Reads the flag /v1/me sends; a server without it reports a complete person. */
export const needsOnboarding = (
  me: { needs_onboarding?: boolean } | null | undefined
): boolean => me?.needs_onboarding === true

/** Answers whether the recorded completion belongs to this person on this server. */
export const onboardingDoneFor = (
  done: OnboardingDone | null,
  me: { id: string } | null,
  origin: string | null
): boolean =>
  done !== null &&
  me !== null &&
  origin !== null &&
  done.personId === me.id &&
  done.origin === origin

/** Answers whether this person is still inside the first-run flow. */
export const inFirstRun = (
  me: OnboardingMe | null,
  done: OnboardingDone | null
): boolean => me === null || needsOnboarding(me) || done !== null

/** Answers whether this person still has to see the first-run flow. */
export const shouldShowFlow = (
  me: OnboardingMe | null,
  done: OnboardingDone | null,
  origin: string | null
): boolean => needsOnboarding(me) && !onboardingDoneFor(done, me, origin)

/** What the first-run gate does on the screen it is looking at. */
export type FirstRunAction =
  | { kind: "wait" }
  | { kind: "none" }
  | { kind: "intro" }
  | { kind: "about"; invite: string }
  | { kind: "join"; invite: string }
  | { kind: "push"; path: string }

const isAuthScreen = (pathname: string): boolean =>
  pathname.startsWith("/sign-in") ||
  pathname.startsWith("/review-sign-in") ||
  pathname.startsWith("/connect")

/**
 * Decides where the gate sends a person, or that it waits for the flow or does
 * nothing. One function for every screen keeps two effects from disagreeing
 * about the same person, which sent an unlocked join link through the whole
 * introduction.
 */
export const firstRunAction = (input: {
  decided: boolean
  done: OnboardingDone | null
  invite: string | null
  joinToken: string | null
  me: OnboardingMe | null
  origin: string | null
  pathname: string
  pushPath: PendingPushPath | null
  signedIn: boolean
}): FirstRunAction => {
  if (
    isAuthScreen(input.pathname) ||
    input.pathname.startsWith("/invite-server") ||
    input.pathname.startsWith("/onboarding")
  ) {
    return { kind: "none" }
  }
  if (!input.signedIn) {
    return { kind: "none" }
  }
  if (input.me === null) {
    return { kind: "wait" }
  }

  const flow = shouldShowFlow(input.me, input.done, input.origin)
  const carried = input.invite ?? input.joinToken

  if (carried !== null) {
    if (!flow) {
      const join = `/join/${carried}`
      return input.pathname === join
        ? { kind: "none" }
        : { kind: "join", invite: carried }
    }
    return input.decided ? { kind: "none" } : { kind: "about", invite: carried }
  }

  if (
    !flow &&
    input.pushPath !== null &&
    !openedPushPaths.has(input.pushPath.storedAt) &&
    !pushPathMatches(input.pathname, input.pushPath.path)
  ) {
    openedPushPaths.add(input.pushPath.storedAt)
    return { kind: "push", path: input.pushPath.path }
  }

  if (input.decided) {
    return { kind: "none" }
  }

  return flow ? { kind: "intro" } : { kind: "none" }
}

const openedPushPaths = new Set<number>()

/** Forgets which kept push paths this session already opened, at session end. */
export const resetOpenedPushPaths = (): void => {
  openedPushPaths.clear()
}

const sentThisLaunch = new Set<string>()

const completionKey = (done: OnboardingDone): string =>
  `${done.origin}\u0000${done.personId}`

/** Records that this launch already sent the completion for this person. */
export const noteCompletionSent = (done: OnboardingDone): void => {
  sentThisLaunch.add(completionKey(done))
}

/** Answers whether this launch already sent the completion for this person. */
export const completionSent = (done: OnboardingDone): boolean =>
  sentThisLaunch.has(completionKey(done))

/** Answers whether a recorded completion still has to be sent this launch. */
export const completionPending = (input: {
  done: OnboardingDone | null
  me: OnboardingMe | null
  origin: string | null
  sent: boolean
}): boolean =>
  input.done !== null &&
  needsOnboarding(input.me) &&
  onboardingDoneFor(input.done, input.me, input.origin) &&
  !input.sent

/** Answers whether a completion that just answered still belongs to who sent it. */
export const completionLanded = (input: {
  done: OnboardingDone | null
  origin: string | null
  sent: OnboardingDone
}): boolean =>
  input.origin === input.sent.origin &&
  input.done !== null &&
  input.done.origin === input.sent.origin &&
  input.done.personId === input.sent.personId

/**
 * Sends the completion and answers whether the server took it. A failure is an
 * answer, not an error: the caller has already left the flow.
 */
export const sendCompletion = async (
  send: () => Promise<unknown>,
  onDone: () => void
): Promise<boolean> => {
  try {
    await send()
  } catch {
    return false
  }
  onDone()
  return true
}

/** Starts the second step on the name and the currency the phone already knows. */
export const aboutPrefill = (
  me: { default_currency: string; name: string },
  localeCurrency: string | null
): { currency: string; name: string } => ({
  currency: localeCurrency ?? me.default_currency,
  name: me.name,
})

export const introNext = (replay: boolean): OnboardingTarget =>
  replay ? { kind: "back" } : { kind: "push", path: "/onboarding/about" }

export const introSkip = (replay: boolean): OnboardingTarget =>
  replay ? { kind: "back" } : { kind: "dismissTo", path: "/(tabs)" }

const inviteJoinPath = (invite: string, pasted?: string | null): string =>
  pasted
    ? `/join/${invite}?pasted=${encodeURIComponent(pasted)}`
    : `/join/${invite}`

export const aboutNext = (input: {
  invite: string | null
  pasted?: string | null
  standalone: boolean
}): OnboardingTarget => {
  if (input.standalone) {
    return { kind: "dismissTo", path: "/(tabs)" }
  }
  if (input.invite !== null) {
    return { kind: "replace", path: inviteJoinPath(input.invite, input.pasted) }
  }
  return { kind: "push", path: "/onboarding/start" }
}

export const aboutSkip = (input: {
  invite: string | null
  pasted?: string | null
  standalone: boolean
}): OnboardingTarget => {
  if (input.standalone) {
    return { kind: "back" }
  }
  if (input.invite !== null) {
    return { kind: "replace", path: inviteJoinPath(input.invite, input.pasted) }
  }
  return { kind: "dismissTo", path: "/(tabs)" }
}

export const shouldAskPushPermission = (input: {
  notify: boolean
  permission: PushPermissionState | null
}): boolean => input.notify && input.permission === "undetermined"

export type SetupRecord = {
  aboutSaved: boolean
  origin: string
  personId: string
  skipped: boolean
}

export type SetupRecords = Readonly<Record<string, SetupRecord>>

export const setupRecordKey = (origin: string, personId: string): string =>
  `${origin}\u0000${personId}`

export const shouldShowFinishSetupCard = (input: {
  me: { id: string } | null
  origin: string | null
  records: SetupRecords
}): boolean => {
  if (input.me === null || input.origin === null) {
    return false
  }
  const record = input.records[setupRecordKey(input.origin, input.me.id)]
  return record?.skipped === true && record.aboutSaved !== true
}

export type ChangeServerConfirmation = {
  body: string
  title: string
}

export const changeServerConfirmation = (
  pendingInvite: string | null
): ChangeServerConfirmation | null =>
  pendingInvite === null
    ? null
    : {
        body: "The group invite you opened will be dropped.",
        title: "Change server?",
      }

export const addFriendPath = (): string => `/(tabs)/friends?${addFriendQuery()}`

export type OnboardingChoice = "friend" | "group" | "look"

export const choiceDestination = (
  choice: OnboardingChoice
): OnboardingTarget => {
  switch (choice) {
    case "group":
      return { kind: "replace", path: "/group/new" }
    case "friend":
      return { kind: "dismissTo", path: addFriendPath() }
    case "look":
      return { kind: "dismissTo", path: "/(tabs)" }
  }
}

/** Answers whether this join screen is the one that ends the pending invite. */
export const inviteReached = (
  pendingInvite: string | null,
  token: string
): boolean => pendingInvite !== null && pendingInvite === token

/** Reads the token of a join screen the app is already on. */
export const inviteTokenFromPath = (pathname: string): string | null => {
  const match = /^\/join\/([^/?#]+)/.exec(pathname)
  return match?.[1] ?? null
}

export type OnboardingPerson = {
  default_currency: string
  id: string
  name: string
  needs_onboarding?: boolean
}
