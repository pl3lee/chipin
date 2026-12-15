import { friendlyErrorMessage } from "@chipin/core/errors"

export const errorMessage = (
  error: unknown,
  fallback = "Something went wrong. Please try again."
) => friendlyErrorMessage(error, fallback)
