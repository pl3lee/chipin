import { errorMessage } from "~/features/shell/error-message"

export const balanceNotSettledDetail = (error: unknown): string | null => {
  const detail = errorMessage(error)
  const marker = "balance_not_settled:"
  const index = detail.indexOf(marker)
  if (index === -1) {
    return null
  }

  const message = detail.slice(index + marker.length).trim()
  if (message.length === 0) {
    return "Every balance in this group must be zero first."
  }

  const sentence = message.charAt(0).toUpperCase() + message.slice(1)
  return sentence.endsWith(".") ? sentence : `${sentence}.`
}

export const groupErrorMessage = (error: unknown): string => {
  const detail = balanceNotSettledDetail(error)
  if (detail) {
    return detail
  }

  return errorMessage(error)
}
