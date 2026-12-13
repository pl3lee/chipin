import { isNetworkError, networkFailureMessage } from "@chipin/core/errors"

export const errorMessage = (
  error: unknown,
  fallback = "Something went wrong. Please try again."
) => {
  if (isNetworkError(error)) {
    return networkFailureMessage
  }
  if (error instanceof Error && error.message.length > 0) {
    return error.message
  }

  return fallback
}
