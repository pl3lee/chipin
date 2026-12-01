import { fetchApi } from "~/lib/api.server"

const JSON_HEADERS = {
  Accept: "application/json",
  "Content-Type": "application/json",
}

export type UpdateProfileInput = {
  name: string
  defaultCurrency: string
}

/** Writes the name and default currency through the same PATCH /v1/me as Settings. */
export const updateProfile = async (
  request: Request,
  input: UpdateProfileInput
) => {
  const { response, sessionCookie } = await fetchApi(request, {
    body: JSON.stringify({
      default_currency: input.defaultCurrency,
      name: input.name,
    }),
    headers: JSON_HEADERS,
    method: "PATCH",
    pathname: "/v1/me",
  })

  return { ok: response.ok, response, sessionCookie }
}
