import type {
  AuthorizationRequestResponseBody,
  OAuthClientBody,
} from "@chipin/core/generated/model"
import { fetchApi } from "~/lib/api.server"

export type AgentRequest = {
  client: OAuthClientBody
  scopes: string[]
}

export type AgentRequestLoad = {
  headers: Headers
  request: AgentRequest | null
}

// loadAuthorizationRequest reads the request a client's browser was sent to
// approve. The API answers 404 once the request was used or has expired, which
// is the page's "this link has expired" answer rather than an error.
export const loadAuthorizationRequest = async (
  request: Request,
  requestId: string
): Promise<AgentRequestLoad> => {
  const headers = new Headers()
  const { response, sessionCookie } = await fetchApi(request, {
    headers: { Accept: "application/json" },
    method: "GET",
    pathname: `/v1/oauth/authorization-requests/${encodeURIComponent(requestId)}`,
  })

  if (sessionCookie) {
    headers.append("Set-Cookie", sessionCookie)
  }

  if (!response.ok) {
    return { headers, request: null }
  }

  const body = (await response.json()) as AuthorizationRequestResponseBody

  return {
    headers,
    request: { client: body.client, scopes: body.scopes ?? [] },
  }
}
