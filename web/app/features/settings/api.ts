import { ApiError } from "~/lib/orval-fetch"

export type Me = {
  id: string
  name: string
  email: string | null
  avatar_url: string
  is_placeholder: boolean
  default_currency: string
  // needs_onboarding is required by the API from the first-run release on. A
  // server older than that omits it, and undefined is read as false so a
  // complete person is never sent back to the introduction.
  needs_onboarding?: boolean
}

export type ApiKey = {
  id: string
  name: string
  prefix: string
  created_at: string
  last_used_at: string | null
}

export type CreatedApiKey = ApiKey & {
  api_key: string
}

export type UpdateMeInput = {
  name?: string
  default_currency?: string
}

type APIKeyListBody = {
  api_keys?: APIKeyResponse[]
}

type CreateAPIKeyBody = APIKeyResponse & {
  api_key: string
}

export const settingsQueryKeys = {
  apiKeys: ["settings", "api-keys"] as const,
  me: ["settings", "me"] as const,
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

type APIKeyResponse = Omit<ApiKey, "last_used_at"> & {
  last_used_at?: string | null
}

const withLastUsed = (key: APIKeyResponse): ApiKey => ({
  ...key,
  last_used_at: key.last_used_at ?? null,
})

export const fetchMe = () =>
  request<Me>("/v1/me", { headers: { Accept: "application/json" } })

export const updateMe = (input: UpdateMeInput) =>
  request<Me>("/v1/me", {
    body: JSON.stringify(input),
    headers: JSON_HEADERS,
    method: "PATCH",
  })

export const fetchApiKeys = async (): Promise<ApiKey[]> => {
  const body = await request<APIKeyListBody>("/v1/auth/api-keys", {
    headers: { Accept: "application/json" },
  })

  return (body.api_keys ?? []).map(withLastUsed)
}

export const createApiKey = async (name: string): Promise<CreatedApiKey> => {
  const body = await request<CreateAPIKeyBody>("/v1/auth/api-keys", {
    body: JSON.stringify({ name }),
    headers: JSON_HEADERS,
    method: "POST",
  })

  return { ...body, last_used_at: body.last_used_at ?? null }
}

export const renameApiKey = async (id: string, name: string) => {
  const body = await request<APIKeyResponse>(
    `/v1/auth/api-keys/${encodeURIComponent(id)}`,
    {
      body: JSON.stringify({ name }),
      headers: JSON_HEADERS,
      method: "PATCH",
    }
  )

  return withLastUsed(body)
}

export const revokeApiKey = async (id: string) => {
  await request<unknown>(`/v1/auth/api-keys/${encodeURIComponent(id)}`, {
    headers: { Accept: "application/json" },
    method: "DELETE",
  })
}

export const settingsErrorMessage = (error: unknown) => {
  if (error instanceof ApiError || error instanceof Error) {
    return error.message
  }

  return "Something went wrong. Please try again."
}
