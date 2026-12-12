import {
  buildReport,
  type Telemetry,
  type TelemetryEvent,
  type TelemetryPlatform,
} from "@chipin/core/telemetry"
import { sanitizedError } from "./telemetry-redaction"

let currentConfig: Telemetry | null = null
let generation = 0
let exceptionSink: ((error: unknown) => boolean) | null = null
let handlersInstalled = false
let lastFingerprint = ""

export const setCurrentTelemetry = (config: Telemetry | null): void => {
  if (JSON.stringify(config) === JSON.stringify(currentConfig)) {
    return
  }
  currentConfig = config
  generation += 1
  lastFingerprint = ""
}

export const setExceptionSink = (
  sink: ((error: unknown) => boolean) | null
): void => {
  exceptionSink = sink
}

export const getCurrentTelemetry = (): Telemetry | null => currentConfig

export const getTelemetryGeneration = (): number => generation

export type ReportDetails = {
  duration_ms?: number
  request_id?: string
  status?: number
}

export const sendTelemetryReport = async (
  config: Telemetry | null,
  platform: TelemetryPlatform,
  event: TelemetryEvent,
  details?: ReportDetails
): Promise<boolean> => {
  try {
    const report = buildReport(config, platform, event, details)
    if (report === null) {
      return false
    }
    const response = await fetch("/v1/telemetry", {
      body: JSON.stringify(report),
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      method: "POST",
    })
    return response.ok
  } catch {
    return false
  }
}

export const reportClientEvent = (
  event: TelemetryEvent,
  details?: ReportDetails
): Promise<boolean> => sendTelemetryReport(currentConfig, "web", event, details)

export const reportProductEvent = (event: TelemetryEvent): Promise<boolean> =>
  reportClientEvent(event)

export const createStartOnce = (): {
  reset: () => void
  (): boolean
} => {
  let spent = false
  const once = (() => {
    if (spent) {
      return false
    }
    spent = true
    return true
  }) as { reset: () => void } & (() => boolean)
  once.reset = () => {
    spent = false
  }
  return once
}

export const handleClientError = (error: unknown): void => {
  try {
    const config = currentConfig
    if (config === null || !config.errors || config.provider === "off") {
      return
    }
    const clean = sanitizedError(error)
    const fingerprint = `${clean.name}:${clean.stack ?? ""}`
    if (fingerprint === lastFingerprint) {
      return
    }
    lastFingerprint = fingerprint
    if (exceptionSink?.(error)) {
      return
    }
    if (config.provider === "otlp") {
      void sendTelemetryReport(config, "web", "unexpected_error")
    }
  } catch {
    // Reporting must never replace the original failure.
  }
}

const onWindowError = (event: ErrorEvent): void => {
  handleClientError(event.error ?? event.message)
}

const onUnhandledRejection = (event: PromiseRejectionEvent): void => {
  handleClientError(event.reason)
}

export const installClientErrorHandlers = (): void => {
  if (handlersInstalled || typeof window === "undefined") {
    return
  }
  window.addEventListener("error", onWindowError)
  window.addEventListener("unhandledrejection", onUnhandledRejection)
  handlersInstalled = true
}

export const removeClientErrorHandlers = (): void => {
  if (!handlersInstalled || typeof window === "undefined") {
    return
  }
  window.removeEventListener("error", onWindowError)
  window.removeEventListener("unhandledrejection", onUnhandledRejection)
  handlersInstalled = false
}
