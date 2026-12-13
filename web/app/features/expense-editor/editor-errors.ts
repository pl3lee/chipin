import {
  editorFieldForMessage,
  type FieldError,
} from "@chipin/core/expense-editor"
import { errorMessage } from "~/features/shell/error-message"
import { ApiError } from "~/lib/orval-fetch"

export const errorField = (error: unknown): FieldError => {
  const message = errorMessage(error)
  if (error instanceof ApiError) {
    return { field: editorFieldForMessage(message), message }
  }
  return { field: "general", message }
}
