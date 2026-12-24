import { env } from "~/lib/env.server"
import {
  clearSession,
  clearWelcomeSkipped,
  getSessionToken,
  setSessionToken,
} from "~/lib/session.server"

type FetchApiOptions = {
  // body replaces the caller's body for flows the browser does not submit
  // itself, such as the JSON confirmation the delete-account call needs.
  body?: string
  headers?: HeadersInit
  method?: string
  pathname?: string
  search?: string
}

type FetchApiResult = {
  response: Response
  sessionCookie?: string
}

type StreamingRequestInit = RequestInit & { duplex: "half" }

const MAX_AVATAR_REQUEST_BYTES = 6 * 1024 * 1024

const FORWARDED_REQUEST_HEADERS_TO_STRIP = [
  "connection",
  "content-length",
  "cookie",
  "host",
]

const RESPONSE_HEADERS_TO_STRIP = [
  "authorization",
  "content-length",
  "set-cookie",
]

const STREAMED_RESPONSE_HEADERS_TO_STRIP = [
  "authorization",
  "content-encoding",
  "content-length",
  "set-cookie",
]

const getApiUrl = (request: Request, pathname?: string, search?: string) => {
  const requestUrl = new URL(request.url)
  const targetUrl = new URL(env.apiOrigin)

  targetUrl.pathname = pathname ?? requestUrl.pathname
  targetUrl.search = search ?? requestUrl.search

  return targetUrl
}

const readRequestBody = async (request: Request) => {
  if (request.method === "GET" || request.method === "HEAD") {
    return undefined
  }

  return request.arrayBuffer()
}

const readLimitedRequestBody = async (
  request: Request,
  limit: number
): Promise<ArrayBuffer | null> => {
  const contentLength = request.headers.get("content-length")
  if (contentLength !== null && Number(contentLength) > limit) {
    return null
  }

  const stream = request.body
  if (!stream) {
    return new ArrayBuffer(0)
  }

  const reader = stream.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) {
        break
      }
      total += value.byteLength
      if (total > limit) {
        await reader.cancel()
        return null
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }

  const body = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    body.set(chunk, offset)
    offset += chunk.byteLength
  }
  return body.buffer
}

const avatarUploadTooLargeResponse = () =>
  new Response(
    JSON.stringify({
      detail: "avatar request must be 6 MiB or smaller",
      key: "invalid_request",
      status: 413,
      title: "Request Entity Too Large",
    }),
    {
      headers: { "Content-Type": "application/problem+json" },
      status: 413,
    }
  )

const extractBearerToken = (value: string | null) => {
  if (!value?.startsWith("Bearer ")) {
    return null
  }

  const sessionToken = value.slice("Bearer ".length).trim()
  return sessionToken.length > 0 ? sessionToken : null
}

const hasAuthorization = (headers: Headers) =>
  (headers.get("Authorization") ?? "").trim() !== ""

type UpstreamRequest = {
  hasCallerAuthorization: boolean
  headers: Headers
}

const buildUpstreamHeaders = async (
  request: Request,
  headersOverride?: HeadersInit
): Promise<UpstreamRequest> => {
  const upstreamHeaders = new Headers(request.headers)
  for (const headerName of FORWARDED_REQUEST_HEADERS_TO_STRIP) {
    upstreamHeaders.delete(headerName)
  }

  const overrideHeaders = new Headers(headersOverride)
  const hasCallerAuthorization =
    hasAuthorization(upstreamHeaders) || hasAuthorization(overrideHeaders)

  if (!hasCallerAuthorization) {
    const sessionToken = await getSessionToken(request)
    if (sessionToken) {
      upstreamHeaders.set("Authorization", `Bearer ${sessionToken}`)
    }
  }

  for (const [headerName, headerValue] of overrideHeaders) {
    upstreamHeaders.set(headerName, headerValue)
  }

  return { hasCallerAuthorization, headers: upstreamHeaders }
}

export const fetchApi = async (
  request: Request,
  options: FetchApiOptions = {}
): Promise<FetchApiResult> => {
  const method = options.method ?? request.method
  const targetUrl = getApiUrl(request, options.pathname, options.search)
  const isAvatarUpload =
    method.toUpperCase() === "PUT" && targetUrl.pathname === "/v1/me/avatar"
  let body: BodyInit | undefined
  if (options.body !== undefined) {
    body = options.body
  } else if (method === "GET" || method === "HEAD") {
    body = undefined
  } else if (isAvatarUpload) {
    const avatarBody = await readLimitedRequestBody(
      request,
      MAX_AVATAR_REQUEST_BYTES
    )
    if (avatarBody === null) {
      return { response: avatarUploadTooLargeResponse() }
    }
    body = avatarBody
  } else {
    body = await readRequestBody(request)
  }
  const { hasCallerAuthorization, headers } = await buildUpstreamHeaders(
    request,
    options.headers
  )

  const send = async (upstreamHeaders: Headers) =>
    await fetch(targetUrl, {
      body,
      headers: upstreamHeaders,
      method,
      redirect: "manual",
    })

  let response = await send(headers)

  // The API only applies LOCAL_AUTH_BYPASS to requests that arrive without
  // credentials, so a stale session cookie (expired, revoked, or dropped from
  // Redis) answers 401 and would send local development to the Google sign-in
  // page. Retry once without them so the bypass can issue a fresh session in
  // the same request.
  if (
    response.status === 401 &&
    env.localAuthBypass &&
    !hasCallerAuthorization &&
    headers.has("Authorization")
  ) {
    const anonymousHeaders = new Headers(headers)
    anonymousHeaders.delete("Authorization")
    response = await send(anonymousHeaders)
  }

  const issuedToken = extractBearerToken(response.headers.get("Authorization"))

  return {
    response,
    sessionCookie:
      issuedToken && !hasCallerAuthorization
        ? await setSessionToken(issuedToken)
        : undefined,
  }
}

export const proxyApiRequest = async (
  request: Request,
  options: FetchApiOptions = {}
) => {
  const { response, sessionCookie } = await fetchApi(request, options)
  const responseHeaders = new Headers(response.headers)

  for (const headerName of RESPONSE_HEADERS_TO_STRIP) {
    responseHeaders.delete(headerName)
  }

  if (sessionCookie) {
    responseHeaders.append("Set-Cookie", sessionCookie)
  }

  const issuedToken = sessionCookie
    ? response.headers.get("Authorization")
    : null
  if (issuedToken) {
    responseHeaders.set("Authorization", issuedToken)
  }

  return new Response(response.body, {
    headers: responseHeaders,
    status: response.status,
    statusText: response.statusText,
  })
}

// MCP speaks Streamable HTTP: requests carry a streaming body and responses are
// server-sent events that must not be buffered. The caller's Authorization
// header is the whole credential, so it is forwarded unchanged and the browser
// session cookie is never added.
export const proxyStreamingApiRequest = async (
  request: Request,
  options: FetchApiOptions = {}
) => {
  const targetUrl = getApiUrl(request, options.pathname, options.search)
  const upstreamHeaders = new Headers(request.headers)
  for (const headerName of FORWARDED_REQUEST_HEADERS_TO_STRIP) {
    upstreamHeaders.delete(headerName)
  }

  if (options.headers) {
    const overrideHeaders = new Headers(options.headers)
    for (const [headerName, headerValue] of overrideHeaders) {
      upstreamHeaders.set(headerName, headerValue)
    }
  }

  const hasBody = request.method !== "GET" && request.method !== "HEAD"
  const init: StreamingRequestInit = {
    body: hasBody ? request.body : undefined,
    duplex: "half",
    headers: upstreamHeaders,
    method: request.method,
    redirect: "manual",
  }
  const response = await fetch(targetUrl, init)
  const responseHeaders = new Headers(response.headers)

  for (const headerName of STREAMED_RESPONSE_HEADERS_TO_STRIP) {
    responseHeaders.delete(headerName)
  }

  return new Response(response.body, {
    headers: responseHeaders,
    status: response.status,
    statusText: response.statusText,
  })
}

// deleteAccount tells the API to delete the signed-in person's account. The
// cookie is cleared after the 204, when the session is gone, and after a 401,
// when it is already worthless. A 5xx means the account still exists, so the
// person stays signed in and can try again.
export const deleteAccount = async (request: Request) => {
  const { response } = await fetchApi(request, {
    body: JSON.stringify({ confirm: "DELETE" }),
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    method: "DELETE",
    pathname: "/v1/me",
  })

  if (response.ok) {
    return {
      headers: await sessionEndedHeaders(request),
      ok: true as const,
    }
  }

  if (response.status === 401) {
    return {
      headers: await sessionEndedHeaders(request),
      ok: false as const,
      response,
    }
  }

  return { headers: new Headers(), ok: false as const, response }
}

const sessionEndedHeaders = async (request: Request) => {
  const headers = new Headers({
    "Set-Cookie": await clearSession(request),
  })
  headers.append("Set-Cookie", await clearWelcomeSkipped())
  return headers
}

type CompletionResult = {
  ok: boolean
  response: Response | undefined
  sessionCookie: string | undefined
}

// completeOnboarding finishes the flow; the caller has read the request's form.
// A call the network never delivered is a failure like any other: the caller
// keeps its record and lets the person go.
export const completeOnboarding = async (
  request: Request
): Promise<CompletionResult> => {
  try {
    const { response, sessionCookie } = await fetchApi(request, {
      body: "",
      headers: { Accept: "application/json" },
      method: "POST",
      pathname: "/v1/me/onboarding/complete",
    })

    return { ok: response.ok, response, sessionCookie }
  } catch {
    return { ok: false, response: undefined, sessionCookie: undefined }
  }
}

export const logoutUser = async (request: Request) => {
  const { response } = await fetchApi(request, {
    headers: { Accept: "application/json" },
    method: "POST",
    pathname: "/v1/auth/logout",
  })
  const headers = await sessionEndedHeaders(request)

  if (response.ok || response.status === 401) {
    return { headers, ok: true as const }
  }

  return { headers, ok: false as const, response }
}
