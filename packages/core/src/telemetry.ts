import {
  type ReportBody,
  ReportBodyEvent,
  ReportBodyPlatform,
  type TelemetryBody,
} from "./generated/model"

export type TelemetryProvider = "posthog" | "otlp" | "off"

export type Telemetry = Omit<TelemetryBody, "provider"> & {
  provider: TelemetryProvider
}

export type TelemetryPlatform = ReportBody["platform"]

export type TelemetryEvent = ReportBody["event"]

type ReportDetails = {
  duration_ms?: number
  request_id?: string
  status?: number
}

const TELEMETRY_PROVIDERS: ReadonlySet<string> = new Set([
  "off",
  "otlp",
  "posthog",
])

const TELEMETRY_PLATFORMS: ReadonlySet<string> = new Set(
  Object.values(ReportBodyPlatform)
)

const TELEMETRY_EVENTS: ReadonlySet<string> = new Set(
  Object.values(ReportBodyEvent)
)

type TelemetryEventKind = "operational" | "product" | "unexpected_error"

const EVENT_KINDS: Record<TelemetryEvent, TelemetryEventKind> = {
  [ReportBodyEvent.api_failed]: "operational",
  [ReportBodyEvent.auth_failed]: "operational",
  [ReportBodyEvent.network_failed]: "operational",
  [ReportBodyEvent.slow_request]: "operational",
  [ReportBodyEvent.upload_failed]: "operational",
  [ReportBodyEvent.expense_submission_failed]: "product",
  [ReportBodyEvent.onboarding_completed]: "product",
  [ReportBodyEvent.receipt_upload_failed]: "product",
  [ReportBodyEvent.settle_up_started]: "product",
  [ReportBodyEvent.unexpected_error]: "unexpected_error",
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const isLoopbackHost = (hostname: string): boolean =>
  hostname === "localhost" ||
  hostname.endsWith(".localhost") ||
  hostname === "::1" ||
  hostname === "[::1]" ||
  /^127(?:\.\d{1,3}){3}$/u.test(hostname)

const hasWhitespaceOrControl = (value: string): boolean => {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0
    if (code <= 0x20 || code === 0x7f) {
      return true
    }
  }
  return /\s/u.test(value)
}

const isValidPosthogHost = (value: string): boolean => {
  if (value.trim() !== value || hasWhitespaceOrControl(value)) {
    return false
  }
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return false
  }
  if (
    url.username !== "" ||
    url.password !== "" ||
    url.search !== "" ||
    url.hash !== ""
  ) {
    return false
  }
  if (url.protocol === "https:") {
    return url.hostname !== ""
  }
  if (url.protocol === "http:") {
    return isLoopbackHost(url.hostname)
  }
  return false
}

const isValidPosthogToken = (value: string): boolean =>
  value !== "" && !hasWhitespaceOrControl(value)

export const parseTelemetry = (value: unknown): Telemetry | null => {
  if (!isRecord(value)) {
    return null
  }

  const {
    environment,
    errors,
    events,
    logs,
    posthog_host: posthogHost,
    posthog_token: posthogToken,
    provider,
    replay_rate: replayRate,
    release,
  } = value

  if (
    typeof provider !== "string" ||
    !TELEMETRY_PROVIDERS.has(provider) ||
    typeof environment !== "string" ||
    typeof release !== "string" ||
    typeof events !== "boolean" ||
    typeof errors !== "boolean" ||
    typeof logs !== "boolean" ||
    typeof posthogHost !== "string" ||
    typeof posthogToken !== "string" ||
    typeof replayRate !== "number" ||
    !Number.isFinite(replayRate) ||
    replayRate < 0 ||
    replayRate > 1
  ) {
    return null
  }

  const rate = replayRate === 0 ? 0 : replayRate

  if (provider === "off" && (events || errors)) {
    return null
  }
  if (provider !== "posthog" && rate > 0) {
    return null
  }
  if (provider !== "posthog" && (posthogHost !== "" || posthogToken !== "")) {
    return null
  }
  if (posthogHost !== "" && !isValidPosthogHost(posthogHost)) {
    return null
  }
  if (posthogToken !== "" && !isValidPosthogToken(posthogToken)) {
    return null
  }

  const posthogNeeded = provider === "posthog" && (events || errors || rate > 0)
  if (posthogNeeded && (posthogHost === "" || posthogToken === "")) {
    return null
  }
  if (!events && !errors && !logs && rate === 0) {
    return null
  }

  return {
    environment,
    errors,
    events,
    logs,
    posthog_host: posthogHost,
    posthog_token: posthogToken,
    provider: provider as TelemetryProvider,
    release,
    replay_rate: rate,
  }
}

export const buildReport = (
  config: Telemetry | null,
  platform: TelemetryPlatform,
  event: TelemetryEvent,
  details?: ReportDetails
): ReportBody | null => {
  if (!isRecord(config)) {
    return null
  }
  if (
    typeof platform !== "string" ||
    !TELEMETRY_PLATFORMS.has(platform) ||
    typeof event !== "string" ||
    !TELEMETRY_EVENTS.has(event)
  ) {
    return null
  }
  if (
    !TELEMETRY_PROVIDERS.has(config.provider as string) ||
    typeof config.events !== "boolean" ||
    typeof config.errors !== "boolean" ||
    typeof config.logs !== "boolean"
  ) {
    return null
  }

  const kind = EVENT_KINDS[event]
  if (kind === "operational") {
    if (!config.logs) {
      return null
    }
  } else if (kind === "product") {
    if (config.provider === "off" || !config.events) {
      return null
    }
  } else if (config.provider !== "otlp" || !config.errors) {
    return null
  }

  if (details !== undefined && !isRecord(details)) {
    return null
  }
  const { duration_ms, request_id, status } = details ?? {}

  if (
    status !== undefined &&
    (!Number.isInteger(status) || status < 100 || status > 599)
  ) {
    return null
  }
  if (
    duration_ms !== undefined &&
    (!Number.isInteger(duration_ms) || duration_ms < 0 || duration_ms > 600000)
  ) {
    return null
  }
  if (
    request_id !== undefined &&
    (typeof request_id !== "string" || !UUID_PATTERN.test(request_id))
  ) {
    return null
  }

  return {
    ...(duration_ms !== undefined ? { duration_ms } : {}),
    event,
    platform,
    ...(request_id !== undefined
      ? { request_id: request_id.toLowerCase() }
      : {}),
    ...(status !== undefined ? { status } : {}),
  }
}

const pathSegments = (path: string): string[] => {
  let pathname = path
  if (path.includes("://") || path.startsWith("//")) {
    try {
      pathname = new URL(path.includes("://") ? path : `https:${path}`).pathname
    } catch {
      pathname = path.split(/[?#]/u)[0] ?? path
    }
  } else {
    pathname = path.split(/[?#]/u)[0] ?? path
  }
  return pathname
    .split("/")
    .filter((segment) => segment !== "")
    .map((segment) => segment.toLowerCase())
}

const isSkippedPath = (segments: readonly string[]): boolean => {
  if (segments[0] === "healthz") {
    return true
  }
  if (segments[0] === "v1" && segments[1] === "telemetry") {
    return true
  }
  if (segments[0] === "v1" && segments[1] === "server") {
    return true
  }
  return (
    segments.length >= 3 &&
    segments[segments.length - 3] === "auth" &&
    segments[segments.length - 2] === "mobile" &&
    segments[segments.length - 1] === "discovery"
  )
}

export const diagnosticEvents = (
  method: string,
  path: string,
  status: number | null,
  durationMs: number
): TelemetryEvent[] => {
  if (typeof method !== "string" || typeof path !== "string") {
    return []
  }
  const segments = pathSegments(path)
  if (isSkippedPath(segments)) {
    return []
  }
  if (
    status !== null &&
    (!Number.isInteger(status) || status < 100 || status > 599)
  ) {
    return []
  }
  if (status === 422) {
    return []
  }
  if (status === 401) {
    return [ReportBodyEvent.auth_failed]
  }

  const slow = Number.isFinite(durationMs) && durationMs >= 1000
  if (status !== null && status < 400) {
    return slow ? [ReportBodyEvent.slow_request] : []
  }
  if (status !== null && status < 500) {
    return []
  }

  const writeMethod = method.trim().toUpperCase()
  const isReceiptUpload =
    writeMethod === "PUT" &&
    segments[segments.length - 1] === "receipt" &&
    segments.includes("expenses")
  if (isReceiptUpload) {
    return [
      ReportBodyEvent.upload_failed,
      ReportBodyEvent.receipt_upload_failed,
    ]
  }

  const isExpenseCreate =
    writeMethod === "POST" &&
    segments[0] === "v1" &&
    segments[1] === "expenses" &&
    segments.length === 2
  const isExpenseEdit =
    (writeMethod === "PUT" || writeMethod === "PATCH") &&
    segments[0] === "v1" &&
    segments[1] === "expenses" &&
    segments.length === 3
  if (isExpenseCreate || isExpenseEdit) {
    return status === null
      ? [
          ReportBodyEvent.network_failed,
          ReportBodyEvent.expense_submission_failed,
        ]
      : [ReportBodyEvent.api_failed, ReportBodyEvent.expense_submission_failed]
  }

  return [
    status === null
      ? ReportBodyEvent.network_failed
      : ReportBodyEvent.api_failed,
  ]
}

export const replayEligible = (
  config: Telemetry | null,
  consented: boolean,
  sessionSample: number
): boolean => {
  if (!isRecord(config) || !consented || config.provider !== "posthog") {
    return false
  }
  const rate = config.replay_rate
  if (
    typeof rate !== "number" ||
    !Number.isFinite(rate) ||
    rate <= 0 ||
    rate > 1 ||
    typeof sessionSample !== "number" ||
    !Number.isFinite(sessionSample) ||
    sessionSample < 0 ||
    sessionSample >= 1
  ) {
    return false
  }
  return sessionSample < rate
}
