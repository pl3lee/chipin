import {
  buildReport,
  type Telemetry,
  type TelemetryEvent,
  type TelemetryPlatform,
} from "@chipin/core/telemetry"
import { Platform } from "react-native"

import { getServerEpoch, getSession } from "@/session/store"

export type TelemetrySnapshot = {
  config: Telemetry
  epoch: number
  origin: string
  reportEpoch: number
  token: string | null
}

// reportEpoch changes whenever telemetry is torn down, so every snapshot
// taken before a session end is stale even on the same origin, while a fresh
// session captures the new epoch and reports normally.
let reportEpoch = 0

export const invalidateReports = (): void => {
  reportEpoch += 1
}

export type ReportDetails = {
  duration_ms?: number
  request_id?: string
  status?: number
}

const telemetryPlatform = (): TelemetryPlatform =>
  Platform.OS === "android" ? "android" : "ios"

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu

// parseRequestId accepts only a bare UUID header value. Anything else is
// omitted instead of invalidating the whole report.
export const parseRequestId = (value: string | null): string | undefined => {
  if (value === null || !UUID_PATTERN.test(value)) {
    return undefined
  }
  return value.toLowerCase()
}

// captureTelemetrySnapshot pins the origin, token, config and server epoch a
// report belongs to. A later server switch makes the snapshot stale and its
// reports are dropped instead of landing on the new server.
export const captureTelemetrySnapshot = (): TelemetrySnapshot | null => {
  const session = getSession()
  if (session.origin === null || session.telemetry === null) {
    return null
  }
  return {
    config: session.telemetry,
    epoch: getServerEpoch(),
    origin: session.origin,
    reportEpoch,
    token: session.token,
  }
}

const isCurrent = (snapshot: TelemetrySnapshot): boolean =>
  snapshot.reportEpoch === reportEpoch &&
  snapshot.epoch === getServerEpoch() &&
  getSession().origin === snapshot.origin

// sendTelemetryReport posts one validated report to the snapshot's own origin
// with the captured session. It never throws and never retries: a transport
// failure must not break the app or recurse into diagnostics.
export const sendTelemetryReport = async (
  snapshot: TelemetrySnapshot,
  event: TelemetryEvent,
  details?: ReportDetails
): Promise<void> => {
  try {
    if (!isCurrent(snapshot)) {
      return
    }
    const body = buildReport(
      snapshot.config,
      telemetryPlatform(),
      event,
      details
    )
    if (body === null) {
      return
    }
    const headers: Record<string, string> = {
      Accept: "application/json",
      "Content-Type": "application/json",
    }
    if (snapshot.token !== null && snapshot.token !== "") {
      headers.Authorization = `Bearer ${snapshot.token}`
    }
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 5000)
    try {
      await fetch(new URL("/v1/telemetry", snapshot.origin).toString(), {
        body: JSON.stringify(body),
        credentials: "omit",
        headers,
        method: "POST",
        signal: controller.signal,
      })
    } finally {
      clearTimeout(timer)
    }
  } catch {
    // A failed report is dropped. Diagnostics never break the app.
  }
}

export const reportTelemetry = async (
  event: TelemetryEvent,
  details?: ReportDetails
): Promise<void> => {
  const snapshot = captureTelemetrySnapshot()
  if (snapshot === null) {
    return
  }
  await sendTelemetryReport(snapshot, event, details)
}

export const reportDiagnosticEvents = async (
  snapshot: TelemetrySnapshot | null,
  events: readonly TelemetryEvent[],
  details?: ReportDetails
): Promise<void> => {
  if (snapshot === null) {
    return
  }
  for (const event of events) {
    await sendTelemetryReport(snapshot, event, details)
  }
}

const sentOnce = new Set<string>()

// reportOnce sends one product event for one scope key exactly once per
// launch. The key is the caller-built origin-and-person scope, never content.
export const reportOnce = async (
  key: string,
  event: TelemetryEvent,
  details?: ReportDetails
): Promise<boolean> => {
  if (sentOnce.has(key)) {
    return true
  }
  const snapshot = captureTelemetrySnapshot()
  if (snapshot === null) {
    return false
  }
  sentOnce.add(key)
  await sendTelemetryReport(snapshot, event, details)
  return true
}
