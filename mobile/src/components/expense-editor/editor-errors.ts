import {
  editorFieldForMessage,
  type FieldError,
} from "@chipin/core/expense-editor"
import { ApiError } from "@/api/api-error"
import { describeError } from "@/lib/errors"

export const errorField = (error: unknown): FieldError => {
  const message = describeError(error)
  if (error instanceof ApiError) {
    return { field: editorFieldForMessage(message), message }
  }
  return { field: "general", message }
}
