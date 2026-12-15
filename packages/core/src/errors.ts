export const networkFailureMessage =
  "Can't reach your server. Check that it is running."

export const genericErrorMessage = "Something went wrong. Try again."

const TRANSPORT_PATTERNS: readonly RegExp[] = [
  /failed to fetch/i,
  /network ?request failed/i,
  /networkerror/i,
  /load failed/i,
  /fetch failed/i,
  /java\.net\./i,
  /connectexception/i,
  /sockettimeoutexception/i,
  /timed? ?out/i,
  /timeout/i,
  /econnrefused/i,
  /enotfound/i,
  /eai_again/i,
  /socket hang up/i,
]

const errorMessageText = (error: unknown): string | null => {
  if (error instanceof Error) {
    return error.message
  }
  if (typeof error === "string") {
    return error
  }
  return null
}

const hasNumericStatus = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  typeof (error as { status?: unknown }).status === "number"

export const isNetworkError = (error: unknown): boolean => {
  if (hasNumericStatus(error)) {
    return false
  }
  if (
    typeof error === "object" &&
    error !== null &&
    (error as { name?: unknown }).name === "AbortError"
  ) {
    return true
  }
  const message = errorMessageText(error)
  if (message === null) {
    return false
  }
  return TRANSPORT_PATTERNS.some((pattern) => pattern.test(message))
}

export const isRetryableError = (error: unknown): boolean => {
  if (typeof error !== "object" || error === null) {
    return false
  }

  const { status } = error as { status?: unknown }
  if (typeof status === "number") {
    return status >= 500 && status <= 599
  }

  return isNetworkError(error)
}

export const friendlyErrorMessage = (
  error: unknown,
  fallback: string = genericErrorMessage
): string => {
  if (isNetworkError(error)) {
    return networkFailureMessage
  }
  if (hasNumericStatus(error)) {
    const message = (error as { message?: unknown }).message
    if (typeof message === "string" && message.length > 0) {
      return message
    }
  }
  return fallback
}
