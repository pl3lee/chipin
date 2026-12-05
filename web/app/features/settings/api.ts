import { ApiError } from "~/lib/orval-fetch"

export type Me = {
  id: string
  name: string
  email: string | null
  avatar_url: string
  is_placeholder: boolean
  default_currency: string
  // needs_onboarding is absent on a server older than the first-run release.
  needs_onboarding?: boolean
}

export type UpdateMeInput = {
  name?: string
  default_currency?: string
}

const JSON_HEADERS = {
  Accept: "application/json",
  "Content-Type": "application/json",
}

const parseBody = async (response: Response): Promise<unknown> => {
  if (response.status === 204 || response.status === 205) {
    return {}
  }

  const text = await response.text()
  if (!text) {
    return {}
  }

  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

const request = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
  const response = await fetch(path, { credentials: "include", ...init })
  const data = await parseBody(response)

  if (!response.ok) {
    throw new ApiError({
      data,
      headers: response.headers,
      status: response.status,
      statusText: response.statusText,
    })
  }

  return data as T
}

export const fetchMe = () =>
  request<Me>("/v1/me", { headers: { Accept: "application/json" } })

export const updateMe = (input: UpdateMeInput) =>
  request<Me>("/v1/me", {
    body: JSON.stringify(input),
    headers: JSON_HEADERS,
    method: "PATCH",
  })

export const settingsErrorMessage = (error: unknown) => {
  if (error instanceof ApiError || error instanceof Error) {
    return error.message
  }

  return "Something went wrong. Please try again."
}
