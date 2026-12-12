export const errorMessage = (
  error: unknown,
  fallback = "Something went wrong. Please try again."
) => {
  if (error instanceof Error && error.message.length > 0) {
    return error.message
  }

  return fallback
}
