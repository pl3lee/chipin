import type { ErrorModel } from "@chipin/core/generated/model"

export const isErrorModel = (body: unknown): body is ErrorModel =>
  typeof body === "object" && body !== null && "key" in body

// customFetch already rejects non-2xx responses, so a success body is never an
// ErrorModel; this narrows the generated success-or-error unions for callers.
export const successData = <T>(
  body: T | ErrorModel | null | undefined
): T | null => {
  if (body === null || body === undefined || isErrorModel(body)) {
    return null
  }

  return body as T
}
