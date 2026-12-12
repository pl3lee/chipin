import { errorMessage } from "~/features/shell/error-message"
import { ApiError } from "~/lib/orval-fetch"

export const apiErrorDetail = (error: unknown): string | null => {
  if (error instanceof ApiError) {
    const data: unknown = error.data
    if (
      typeof data === "object" &&
      data !== null &&
      "detail" in data &&
      typeof data.detail === "string" &&
      data.detail.length > 0
    ) {
      return data.detail
    }

    return error.message
  }

  if (error instanceof Error) {
    return error.message
  }

  return null
}

export const balanceNotSettledDetail = (error: unknown): string | null => {
  const detail = apiErrorDetail(error)
  if (!detail) {
    return null
  }

  const marker = "balance_not_settled:"
  const index = detail.indexOf(marker)
  if (index === -1) {
    return null
  }

  const message = detail.slice(index + marker.length).trim()
  if (message.length === 0) {
    return "Every balance in this group must be zero first."
  }

  return `${message.charAt(0).toUpperCase() + message.slice(1)}.`
}

export const groupErrorMessage = (error: unknown): string => {
  const detail = balanceNotSettledDetail(error)
  if (detail) {
    return detail
  }

  return errorMessage(error)
}
