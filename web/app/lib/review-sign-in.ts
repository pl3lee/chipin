// The App Review sign-in is one quiet way in, next to Google and Apple. These
// helpers keep the page and its action saying the same sentences.

export const reviewSignInPath = "/app-review"

export type ReviewSignInFailure =
  | "invalid_credentials"
  | "too_many_attempts"
  | "failed"

export const reviewSignInFailure = (status: number): ReviewSignInFailure => {
  if (status === 401) {
    return "invalid_credentials"
  }
  if (status === 429) {
    return "too_many_attempts"
  }

  return "failed"
}

export const reviewSignInMessage = (failure: ReviewSignInFailure): string => {
  switch (failure) {
    case "invalid_credentials":
      return "Wrong email or password."
    case "too_many_attempts":
      return "Too many attempts. Try again in 15 minutes."
    case "failed":
      return "Sign-in failed. Try again."
  }
}
