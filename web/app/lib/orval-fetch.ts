import { isLocalAvatarUrl } from "@chipin/core/avatar"
import { moderationMessage } from "@chipin/core/moderation"
import { diagnosticEvents } from "@chipin/core/telemetry"

import { toast } from "sonner"

import {
  getCurrentTelemetry,
  getTelemetryGeneration,
  sendTelemetryReport,
} from "~/lib/telemetry-relay"

const NO_BODY_STATUS_CODES = new Set([204, 205, 304])
const AVATAR_IMAGE_TYPES = new Set(["image/jpeg", "image/png"])

const getErrorDetail = (data: unknown) => {
  if (
    typeof data === "object" &&
    data !== null &&
    "detail" in data &&
    typeof data.detail === "string" &&
    data.detail.length > 0
  ) {
    return data.detail
  }

  if (typeof data === "string" && data.length > 0) {
    return data
  }

  return null
}

const isAvatarImageRead = (
  url: string,
  init: RequestInit | undefined,
  response: Response
): boolean => {
  if ((init?.method ?? "GET").toUpperCase() !== "GET" || !response.ok) {
    return false
  }
  const contentType = response.headers
    .get("content-type")
    ?.split(";")[0]
    ?.trim()
    .toLowerCase()
  if (!contentType || !AVATAR_IMAGE_TYPES.has(contentType)) {
    return false
  }
  try {
    return isLocalAvatarUrl(new URL(url, "https://chipin.invalid").pathname)
  } catch {
    return false
  }
}

const parseResponseData = async (response: Response) => {
  if (NO_BODY_STATUS_CODES.has(response.status)) {
    return {}
  }

  const bodyText = await response.text()
  if (!bodyText) {
    return {}
  }

  try {
    return JSON.parse(bodyText)
  } catch {
    return bodyText
  }
}

export class ApiError<ErrorData = unknown> extends Error {
  readonly data: ErrorData
  readonly headers: Headers
  readonly status: number

  constructor({
    data,
    headers,
    status,
    statusText,
  }: {
    data: ErrorData
    headers: Headers
    status: number
    statusText: string
  }) {
    super(
      getErrorDetail(data) ??
        (statusText || `Request failed with status ${status}.`)
    )
    this.name = "ApiError"
    this.data = data
    this.headers = headers
    this.status = status
  }
}

const now = (): number =>
  typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now()

const isAbort = (error: unknown): boolean =>
  error instanceof DOMException && error.name === "AbortError"

type ReportContext = {
  config: ReturnType<typeof getCurrentTelemetry>
  generation: number
  method: string
  path: string
  startedAt: number
}

const reportDiagnostics = (
  context: ReportContext,
  status: number | null,
  requestId: string | undefined
): void => {
  try {
    if (context.generation !== getTelemetryGeneration()) {
      return
    }
    const durationMs = Math.max(0, Math.round(now() - context.startedAt))
    const events = diagnosticEvents(
      context.method,
      context.path,
      status,
      durationMs
    )
    for (const event of events) {
      void sendTelemetryReport(context.config, "web", event, {
        duration_ms: durationMs,
        ...(requestId !== undefined ? { request_id: requestId } : {}),
        ...(status !== null ? { status } : {}),
      })
    }
  } catch {
    // Diagnostics never break the call they describe.
  }
}

export const customFetch = async <T>(
  url: string,
  init?: RequestInit
): Promise<T> => {
  const context: ReportContext = {
    config: getCurrentTelemetry(),
    generation: getTelemetryGeneration(),
    method: init?.method ?? "GET",
    path: url,
    startedAt: now(),
  }
  let response: Response
  try {
    response = await fetch(url, {
      credentials: "include",
      ...init,
    })
  } catch (error) {
    if (!isAbort(error)) {
      reportDiagnostics(context, null, undefined)
    }
    throw error
  }
  const requestId = response.headers.get("x-request-id") ?? undefined
  // Report before reading the body: a slow body is not a call failure.
  reportDiagnostics(context, response.status, requestId)
  const data = isAvatarImageRead(url, init, response)
    ? await response.blob()
    : await parseResponseData(response)

  if (!response.ok) {
    throw new ApiError({
      data,
      headers: response.headers,
      status: response.status,
      statusText: response.statusText,
    })
  }

  const notice = moderationMessage(response.headers)
  if (notice) {
    toast.info(notice)
  }

  return {
    data,
    headers: response.headers,
    status: response.status,
  } as T
}

export type ErrorType<Error> = ApiError<Error>
export type BodyType<BodyData> = BodyData
