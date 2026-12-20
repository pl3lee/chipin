import { isLocalAvatarUrl } from "@chipin/core/avatar"
import { moderationMessage } from "@chipin/core/moderation"
import { diagnosticEvents } from "@chipin/core/telemetry"
import { announceModeration } from "@/lib/moderation-notice"
import { endExpiredSession } from "@/session/expiry"
import {
  getSession,
  getSessionOrigin,
  getSessionToken,
  persistToken,
} from "@/session/store"
import {
  captureTelemetrySnapshot,
  parseRequestId,
  reportDiagnosticEvents,
  type TelemetrySnapshot,
} from "@/telemetry/report"

import { ApiError } from "./api-error"

const NO_BODY_STATUS_CODES = new Set([204, 205, 304])
const AVATAR_IMAGE_TYPES = new Set(["image/jpeg", "image/png"])

const responseMediaType = (response: Response): string =>
  (response.headers.get("Content-Type") ?? "")
    .split(";")[0]
    ?.trim()
    .toLowerCase() ?? ""

const isAvatarImageRead = (
  path: string,
  method: string,
  response: Response
): boolean => {
  if (method !== "GET" || !response.ok) {
    return false
  }
  const mediaType = responseMediaType(response)
  if (!mediaType || !AVATAR_IMAGE_TYPES.has(mediaType)) {
    return false
  }
  try {
    return isLocalAvatarUrl(new URL(path, "https://chipin.invalid").pathname)
  } catch {
    return false
  }
}

const parseResponseData = async (
  response: Response,
  path: string,
  method: string
): Promise<unknown> => {
  if (NO_BODY_STATUS_CODES.has(response.status)) {
    return {}
  }

  if (isAvatarImageRead(path, method, response)) {
    return response.blob()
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

const reportFor = async (
  snapshot: TelemetrySnapshot | null,
  path: string,
  init: RequestInit | undefined,
  status: number | null,
  durationMs: number,
  headers?: Headers
): Promise<void> => {
  if (snapshot === null || init?.signal?.aborted) {
    return
  }
  const method = init?.method ?? "GET"
  const events = diagnosticEvents(method, path, status, durationMs)
  if (events.length === 0) {
    return
  }
  const requestId =
    headers !== undefined
      ? parseRequestId(headers.get("x-request-id"))
      : undefined
  await reportDiagnosticEvents(snapshot, events, {
    duration_ms: Math.min(600000, Math.max(0, Math.round(durationMs))),
    ...(requestId !== undefined ? { request_id: requestId } : {}),
    ...(status !== null ? { status } : {}),
  })
}

export const customFetch = async <T>(
  path: string,
  init?: RequestInit
): Promise<T> => {
  const session = getSession()
  const tokenUsed = session.token
  const snapshot = captureTelemetrySnapshot()
  const startedAt = Date.now()

  const method = (init?.method ?? "GET").toUpperCase()
  let response: Response
  try {
    response = await send(path, init, tokenUsed)
  } catch (error) {
    void reportFor(snapshot, path, init, null, Date.now() - startedAt).catch(
      () => undefined
    )
    throw error
  }

  if (
    response.status === 401 &&
    session.signIn === "local-bypass" &&
    tokenUsed !== null &&
    (init?.body === undefined || typeof init.body === "string")
  ) {
    try {
      response = await send(path, init, null)
    } catch (error) {
      void reportFor(snapshot, path, init, null, Date.now() - startedAt).catch(
        () => undefined
      )
      throw error
    }
  }

  if (response.status === 401) {
    // Initiated before the teardown, never awaited: the send starts now with
    // the snapshot's token while the session is still current, and the
    // teardown proceeds without waiting for the network.
    void reportFor(
      snapshot,
      path,
      init,
      response.status,
      Date.now() - startedAt,
      response.headers
    ).catch(() => undefined)
    // Only a request that used the current token ends the session, so the
    // teardown's own calls and a late answer cannot end the next one.
    if (getSessionToken() === tokenUsed) {
      await endExpiredSession()
    }
    throw new ApiError({
      data: await parseResponseData(response, path, method),
      headers: response.headers,
      status: response.status,
      statusText: "Your session ended. Sign in again.",
    })
  }

  await captureSessionToken(response)

  const data = await parseResponseData(response, path, method)

  if (!response.ok) {
    void reportFor(
      snapshot,
      path,
      init,
      response.status,
      Date.now() - startedAt,
      response.headers
    ).catch(() => undefined)
    throw new ApiError({
      data,
      headers: response.headers,
      status: response.status,
      statusText: response.statusText,
    })
  }

  void reportFor(
    snapshot,
    path,
    init,
    response.status,
    Date.now() - startedAt,
    response.headers
  ).catch(() => undefined)

  const notice = moderationMessage(response.headers)
  if (notice) {
    announceModeration(notice)
  }

  return {
    data,
    headers: response.headers,
    status: response.status,
  } as T
}

export type ErrorType<Error> = ApiError<Error>
export type BodyType<BodyData> = BodyData
