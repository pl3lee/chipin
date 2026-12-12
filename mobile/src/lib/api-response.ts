import type { ErrorModel } from "@chipin/core/generated/model"

const isErrorModel = (body: unknown): body is ErrorModel =>
  typeof body === "object" && body !== null && "key" in body

export const successData = <T>(
  body: T | ErrorModel | null | undefined
): T | null => {
  if (body === null || body === undefined || isErrorModel(body)) {
    return null
  }

  return body
}
