import { ApiError } from "@/api/api-error"
import type { EditorField, FieldError } from "@/lib/expense-editor-state"

export const errorMessage = (error: unknown) =>
  error instanceof Error && error.message !== ""
    ? error.message
    : "Something went wrong. Please try again."

const fieldForError = (message: string): EditorField => {
  const lower = message.toLowerCase()
  if (lower.includes("payer") || lower.includes("paid")) {
    return "payer"
  }
  if (
    lower.includes("split") ||
    lower.includes("percent") ||
    lower.includes("share") ||
    lower.includes("adjust") ||
    lower.includes("item") ||
    lower.includes("owed") ||
    lower.includes("assign")
  ) {
    return "split"
  }
  if (lower.includes("description")) {
    return "description"
  }
  if (lower.includes("categor")) {
    return "category"
  }
  if (lower.includes("date") || lower.includes("repeat")) {
    return "date"
  }
  if (
    lower.includes("currency") ||
    lower.includes("amount") ||
    lower.includes("total")
  ) {
    return "amount"
  }
  return "general"
}

export const errorField = (error: unknown): FieldError => {
  const message = errorMessage(error)
  if (error instanceof ApiError) {
    return { field: fieldForError(message), message }
  }
  return { field: "general", message }
}
