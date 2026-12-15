import { friendlyErrorMessage } from "@chipin/core/errors"

import { ApiError } from "@/api/api-error"

export const isNotFoundError = (error: unknown): boolean =>
  error instanceof ApiError && error.status === 404

const CURATED_ERROR_NAMES: ReadonlySet<string> = new Set([
  "DiscoveryError",
  "ServerCheckError",
  "ServerUrlError",
])

export const describeError = (
  error: unknown,
  fallback = "Something went wrong. Try again."
): string => {
  if (error instanceof ApiError && error.status === 401) {
    return "Your session ended. Sign in again."
  }
  if (
    error instanceof Error &&
    CURATED_ERROR_NAMES.has(error.name) &&
    error.message !== ""
  ) {
    return error.message
  }
  return friendlyErrorMessage(error, fallback)
}
