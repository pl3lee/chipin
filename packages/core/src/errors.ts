export const isRetryableError = (error: unknown): boolean => {
  if (typeof error !== "object" || error === null) {
    return false
  }

  const { status } = error as { status?: unknown }
  if (typeof status === "number") {
    return status >= 500
  }

  return error instanceof Error
}
