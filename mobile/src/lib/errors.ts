import { ApiError } from "@/api/api-error"

export const isNotFoundError = (error: unknown): boolean =>
  error instanceof ApiError && error.status === 404

const balanceNotSettledDetail = (error: ApiError): string | null => {
  const marker = "balance_not_settled:"
  const index = error.message.indexOf(marker)
  if (index === -1) {
    return null
  }
  const message = error.message.slice(index + marker.length).trim()
  if (message.length === 0) {
    return "Every balance in this group must be zero first."
  }
  const sentence = `${message.charAt(0).toUpperCase()}${message.slice(1)}`
  return sentence.endsWith(".") ? sentence : `${sentence}.`
}

export const describeError = (
  error: unknown,
  fallback = "Something went wrong. Try again."
): string => {
  if (error instanceof ApiError) {
    if (error.status === 401) {
      return "Your session ended. Sign in again."
    }
    return (
      balanceNotSettledDetail(error) ??
      (error.message === "" ? fallback : error.message)
    )
  }

  if (error instanceof Error) {
    if (
      error.message === "Network request failed" ||
      error.message.includes("Failed to fetch") ||
      error.message.includes("NetworkError")
    ) {
      return "Can't reach your server. Check that it is running."
    }
    return error.message === "" ? fallback : error.message
  }

  return fallback
}
