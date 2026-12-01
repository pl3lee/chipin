import type { OnboardingTarget } from "./onboarding-target"

export type { OnboardingTarget } from "./onboarding-target"

export type OnboardingIntroPage = {
  body: string
  icon: "cash-outline" | "git-compare-outline" | "globe-outline"
  title: string
}

// Three pages at most: an introduction, not a manual.
export const ONBOARDING_INTRO_PAGES: readonly OnboardingIntroPage[] = [
  {
    body: "Log what you paid, choose who shared it, and ChipIn keeps the running balance.",
    icon: "git-compare-outline",
    title: "Split anything",
  },
  {
    body: "Every amount keeps its own currency. ChipIn converts at a rate you can see and undo.",
    icon: "globe-outline",
    title: "Every currency",
  },
  {
    body: "See who owes whom in each group, then record the payment when someone sends it.",
    icon: "cash-outline",
    title: "Settle up",
  },
]

// needsOnboarding reads the flag a server sends from /v1/me. A server older than
// the flag sends nothing, and a person who cannot answer it is already complete.
export const needsOnboarding = (
  me: { needs_onboarding?: boolean } | null | undefined
): boolean => me?.needs_onboarding === true

// aboutPrefill starts the second step on what the phone already knows: the name
// the person signed in with and the currency of the place the phone is set to.
// The server's default is only a fallback, because a person who has not finished
// the flow has not chosen a currency yet.
export const aboutPrefill = (
  me: { default_currency: string; name: string },
  localeCurrency: string | null
): { currency: string; name: string } => ({
  currency: localeCurrency ?? me.default_currency,
  name: me.name,
})

// A person leaves the introduction by finishing the flow, or by going back to
// where they came from when they asked to see it again from Settings.
export const introNext = (replay: boolean): OnboardingTarget =>
  replay ? { kind: "back" } : { kind: "push", path: "/onboarding/about" }

export const introSkip = (replay: boolean): OnboardingTarget =>
  replay ? { kind: "back" } : { kind: "navigate", path: "/(tabs)" }

// Someone who followed an invite link sees only the second step, then the join
// screen: the group is why they are here, so nothing else stands in front of it.
export const aboutNext = (invite: string | null): OnboardingTarget =>
  invite === null
    ? { kind: "push", path: "/onboarding/start" }
    : { kind: "replace", path: `/join/${invite}` }

export const aboutSkip = aboutNext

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

export const ONBOARDING_COMPLETE_NOTICE =
  "ChipIn could not be reached, so your introduction will be offered again next time."

export type OnboardingOutcome =
  | { kind: "leave"; notice: null; target: OnboardingTarget }
  | { kind: "stay"; notice: string }

// A failed completion never holds a person on a step. Skipping still leaves,
// because the flag stays on the server and the next launch offers the flow
// again; a choice stays put with a retry, since it was a route into the app.
export const afterComplete = (
  attempt: "choice" | "skip",
  ok: boolean,
  target: OnboardingTarget
): OnboardingOutcome => {
  if (ok) {
    return { kind: "leave", notice: null, target }
  }
  if (attempt === "skip") {
    return { kind: "leave", notice: null, target }
  }
  return { kind: "stay", notice: ONBOARDING_COMPLETE_NOTICE }
}

// inviteTokenFromPath reads the token of a join screen the app is already on,
// so a person who opened an invite while still unfinished meets the second step
// before the group.
export const inviteTokenFromPath = (pathname: string): string | null => {
  const match = /^\/join\/([^/?#]+)/.exec(pathname)
  return match?.[1] ?? null
}

// $schema is the only part of /v1/me the flow reads that is optional.
export type OnboardingPerson = {
  default_currency: string
  name: string
  needs_onboarding?: boolean
}
