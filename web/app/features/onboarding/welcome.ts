import { addFriendQuery } from "@chipin/core/first-run"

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

/** Reads the button a form was submitted with; anything else is not an intent. */
export const welcomeIntent = (value: unknown): WelcomeIntent | null => {
  switch (value) {
    case "save":
    case "complete":
    case "friend":
    case "group":
    case "skipAbout":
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
      return returnTo
  }
}

export const addFriendDestination = (): string =>
  `/app/friends?${addFriendQuery()}`

export const setupSkippedStorageKey = (userId: string): string =>
  `chipin.setupSkipped.${userId}`

export const aboutSavedStorageKey = (userId: string): string =>
  `chipin.aboutSaved.${userId}`

export const shouldShowFinishSetupCard = (input: {
  aboutSaved: string | null
  stored: string | null
  userId: string
}): boolean =>
  input.stored === "1" && input.aboutSaved !== "1" && input.userId !== ""

export const SETUP_FINISHED_PARAM = "finishSetup"
export const ABOUT_SAVED_PARAM = "aboutSaved"
export const MASKED_NAME_PARAM = "maskedName"
export const MASKED_NAME_NOTICE = "Profanity was masked in: display name."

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
