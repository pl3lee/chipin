import type { OnboardingTarget } from "./onboarding-target"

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

/** Answers whether this person still has to see the first-run flow. */
export const shouldShowFlow = (
  me: { id: string; needs_onboarding?: boolean } | null,
  done: OnboardingDone | null,
  origin: string | null
): boolean => needsOnboarding(me) && !onboardingDoneFor(done, me, origin)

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
  replay ? { kind: "back" } : { kind: "navigate", path: "/(tabs)" }

export const aboutNext = (invite: string | null): OnboardingTarget =>
  invite === null
    ? { kind: "push", path: "/onboarding/start" }
    : { kind: "replace", path: `/join/${invite}` }

export const aboutSkip = (invite: string | null): OnboardingTarget =>
  invite === null
    ? { kind: "navigate", path: "/(tabs)" }
    : { kind: "replace", path: `/join/${invite}` }

export type OnboardingChoice = "friend" | "group" | "look"

export const choiceDestination = (
  choice: OnboardingChoice
): OnboardingTarget => {
  switch (choice) {
    case "group":
      return { kind: "replace", path: "/group/new" }
    case "friend":
      return { kind: "navigate", path: "/(tabs)/friends" }
    case "look":
      return { kind: "navigate", path: "/(tabs)" }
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
