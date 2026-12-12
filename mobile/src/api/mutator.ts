import { endExpiredSession } from "@/session/expiry"
import {
  getSession,
  getSessionOrigin,
  getSessionToken,
  persistToken,
} from "@/session/store"

import { ApiError } from "./api-error"

const NO_BODY_STATUS_CODES = new Set([204, 205, 304])

const parseResponseData = async (response: Response): Promise<unknown> => {
  if (NO_BODY_STATUS_CODES.has(response.status)) {
    return {}
  }

  const text = await response.text()
  if (text === "") {
    return {}
  }

  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

const send = (
  path: string,
  init: RequestInit | undefined,
  token: string | null
): Promise<Response> => {
  const origin = getSessionOrigin()
  if (!origin) {
    return Promise.reject(
      new ApiError({
        data: null,
        headers: new Headers(),
        status: 0,
        statusText: "No server selected. Connect to your server first.",
      })
    )
  }

  const headers = new Headers(init?.headers)
  headers.set("Accept", "application/json")
  if (token) {
    headers.set("Authorization", `Bearer ${token}`)
  }

  return fetch(new URL(path, origin).toString(), { ...init, headers })
}

const captureSessionToken = async (response: Response): Promise<void> => {
  const header = response.headers.get("Authorization")
  if (!header?.startsWith("Bearer ")) {
    return
  }

  const next = header.slice("Bearer ".length).trim()
  if (next !== "" && next !== getSessionToken()) {
    await persistToken(next)
  }
}

export const customFetch = async <T>(
  path: string,
  init?: RequestInit
): Promise<T> => {
  const session = getSession()
  const tokenUsed = session.token

  let response = await send(path, init, tokenUsed)

  if (
    response.status === 401 &&
    session.signIn === "local-bypass" &&
    tokenUsed !== null &&
    (init?.body === undefined || typeof init.body === "string")
  ) {
    response = await send(path, init, null)
  }

  if (response.status === 401) {
    // Only a request that used the current token ends the session, so the
    // teardown's own calls and a late answer cannot end the next one.
    if (getSessionToken() === tokenUsed) {
      await endExpiredSession()
    }
    throw new ApiError({
      data: await parseResponseData(response),
      headers: response.headers,
      status: response.status,
      statusText: "Your session ended. Sign in again.",
    })
  }

  await captureSessionToken(response)

  const data = await parseResponseData(response)

  if (!response.ok) {
    throw new ApiError({
      data,
      headers: response.headers,
      status: response.status,
      statusText: response.statusText,
    })
  }

  return {
    data,
    headers: response.headers,
    status: response.status,
  } as T
}

export type ErrorType<Error> = ApiError<Error>
export type BodyType<BodyData> = BodyData
