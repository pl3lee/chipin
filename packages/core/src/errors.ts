export const networkFailureMessage =
  "Can't reach your server. Check that it is running."

export const isNetworkError = (error: unknown): boolean => {
  if (!(error instanceof Error)) {
    return false
  }
  if (typeof (error as { status?: unknown }).status === "number") {
    return false
  }
  return (
    error.message.includes("Failed to fetch") ||
    error.message.includes("NetworkError") ||
    error.message.includes("Load failed") ||
    error.message === "Network request failed"
  )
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
