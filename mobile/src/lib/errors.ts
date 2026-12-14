import { isNetworkError, networkFailureMessage } from "@chipin/core/errors"

import { ApiError } from "@/api/api-error"

export const isNotFoundError = (error: unknown): boolean =>
  error instanceof ApiError && error.status === 404

export const describeError = (
  error: unknown,
  fallback = "Something went wrong. Try again."
): string => {
  if (error instanceof ApiError) {
    if (error.status === 401) {
      return "Your session ended. Sign in again."
    }
    return error.message === "" ? fallback : error.message
  }

  if (error instanceof Error) {
    if (isNetworkError(error)) {
      return networkFailureMessage
    }
    return error.message === "" ? fallback : error.message
  }

  return fallback
}
