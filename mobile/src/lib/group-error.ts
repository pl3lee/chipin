import { ApiError } from "../api/api-error"

export const isNotFoundError = (error: unknown): boolean =>
  error instanceof ApiError && error.status === 404

export const apiErrorDetail = (error: unknown): string | null => {
  if (error instanceof ApiError) {
    return error.message === "" ? null : error.message
  }

  if (error instanceof Error) {
    return error.message === "" ? null : error.message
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

  return `${message.charAt(0).toUpperCase()}${message.slice(1)}.`
}

export const groupErrorMessage = (error: unknown): string =>
  balanceNotSettledDetail(error) ??
  apiErrorDetail(error) ??
  "Something went wrong. Please try again."
