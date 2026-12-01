import { safeReturnToPath } from "~/lib/return-to"

const APP_HOME = "/app"

// The first-run page only sends a person back into the app they signed in for.
// Anything else, including a path that normalises out of /app, becomes the app
// home, so a crafted return target cannot turn the flow into an open redirect.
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

export type WelcomeStep = "about" | "start"

export const welcomeStep = (value: unknown): WelcomeStep =>
  value === "start" ? "start" : "about"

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
