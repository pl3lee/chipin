import { fetchApi } from "~/lib/api.server"

const JSON_HEADERS = {
  Accept: "application/json",
  "Content-Type": "application/json",
}

export type UpdateProfileInput = {
  name: string
  defaultCurrency: string
}

// updateProfile writes the name and default currency with the same PATCH /v1/me
// the settings page uses, so the first-run flow has no endpoint of its own for
// the profile.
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

// completeOnboarding records that the person finished or skipped the flow. A
// failure is reported to the caller rather than thrown: the person is never
// held on the page because the answer did not arrive.
//
// The body is set explicitly: the caller has already read the form, and fetchApi
// would otherwise try to read the request body a second time.
export const completeOnboarding = async (request: Request) => {
  const { response, sessionCookie } = await fetchApi(request, {
    body: "",
    headers: { Accept: "application/json" },
    method: "POST",
    pathname: "/v1/me/onboarding/complete",
  })

  return { ok: response.ok, response, sessionCookie }
}
