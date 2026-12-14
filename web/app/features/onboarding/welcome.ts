import { safeReturnToPath } from "~/lib/return-to"

const APP_HOME = "/app"

// appReturnTo keeps the target inside /app, so the flow cannot become an open
// redirect.
export const appReturnTo = (value: unknown): string => {
  const path = safeReturnToPath(value)
  if (!path) {
    return APP_HOME
  }

  const url = new URL(path, "http://chipin.invalid")
  if (url.origin !== "http://chipin.invalid") {
    return APP_HOME
  }

  if (url.pathname !== APP_HOME && !url.pathname.startsWith(`${APP_HOME}/`)) {
    return APP_HOME
  }

  return `${url.pathname}${url.search}`
}

export type WelcomeIntent =
  | "complete"
  | "friend"
  | "group"
  | "save"
  | "skipAbout"
  | "standaloneSkip"

/** Reads the button a form was submitted with; anything else is not an intent. */
export const welcomeIntent = (value: unknown): WelcomeIntent | null => {
  switch (value) {
    case "save":
    case "complete":
    case "friend":
    case "group":
    case "skipAbout":
    case "standaloneSkip":
      return value
    default:
      return null
  }
}

export const welcomeDestination = (
  intent: WelcomeIntent,
  returnTo: string
): string => {
  switch (intent) {
    case "group":
      return "/app/groups/new"
    case "friend":
      return addFriendDestination()
    case "save":
    case "complete":
    case "skipAbout":
    case "standaloneSkip":
      return returnTo
  }
}

export const ADD_FRIEND_PARAM = "addFriend"

export const addFriendDestination = (): string =>
  `/app/friends?${ADD_FRIEND_PARAM}=1`

export const addFriendRequested = (value: string | null): boolean =>
  value === "1"

export const setupSkippedStorageKey = (userId: string): string =>
  `chipin.setupSkipped.${userId}`

export const shouldShowFinishSetupCard = (input: {
  stored: string | null
  userId: string
}): boolean => input.stored === "1" && input.userId !== ""

export const SETUP_FINISHED_PARAM = "finishSetup"

export type WelcomeStep = "about" | "start"

export const welcomeStep = (value: unknown): WelcomeStep =>
  value === "start" ? "start" : "about"

export const profileErrorMessage = (key: string | undefined): string => {
  if (key === "invalid_currency") {
    return "Choose a currency from the list."
  }

  if (key === "invalid_name") {
    return "Enter a name between 1 and 80 characters."
  }

  return "Your details were not saved. Try again."
}

export const welcomeNameError = (name: string): string | null => {
  const trimmed = name.trim()
  if (trimmed.length === 0) {
    return "Enter your name."
  }

  if (trimmed.length > 80) {
    return "Keep your name under 80 characters."
  }

  return null
}
