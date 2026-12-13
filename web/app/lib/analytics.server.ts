import { buildReport, type TelemetryEvent } from "@chipin/core/telemetry"
import { PostHog } from "posthog-node"

import { SERVER_DISTINCT_ID } from "~/lib/analytics"
import { env } from "~/lib/env.server"
import { readServerInfo } from "~/lib/server-info.server"
import { getSessionToken } from "~/lib/session.server"
import { sanitizedError, stableErrorClass } from "~/lib/telemetry-redaction"

const clients = new Map<string, PostHog>()

const serverClient = (host: string, token: string): PostHog => {
  const key = `${host}:${token}`
  const existing = clients.get(key)
  if (existing !== undefined) {
    return existing
  }
  const client = new PostHog(token, { flushAt: 1, host })
  clients.set(key, client)
  return client
}

const relay = async (
  request: Request,
  event: TelemetryEvent
): Promise<void> => {
  const { telemetry } = await readServerInfo()
  const report = buildReport(telemetry, "web_server", event)
  if (report === null) {
    return
  }
  const sessionToken = await getSessionToken(request)
  if (!sessionToken) {
    return
  }
  await fetch(`${env.apiOrigin}/v1/telemetry`, {
    body: JSON.stringify(report),
    headers: {
      Authorization: `Bearer ${sessionToken}`,
      "Content-Type": "application/json",
    },
    method: "POST",
    signal: AbortSignal.timeout(1500),
  })
}

export const reportServerProductEvent = async (
  request: Request,
  event: TelemetryEvent
): Promise<void> => {
  try {
    await relay(request, event)
  } catch {
    // Reporting must never replace the action it describes.
  }
}

export const captureServerError = async (
  error: unknown,
  request: Request
): Promise<void> => {
  try {
    const { telemetry } = await readServerInfo()
    if (telemetry === null || !telemetry.errors) {
      return
    }
    if (telemetry.provider === "otlp") {
      await relay(request, "unexpected_error")
      return
    }
    if (telemetry.provider !== "posthog") {
      return
    }
    const clean = sanitizedError(error)
    serverClient(
      telemetry.posthog_host,
      telemetry.posthog_token
    ).captureException(clean, {
      distinctId: SERVER_DISTINCT_ID,
      properties: {
        application: "chipin",
        environment: telemetry.environment,
        error_class: stableErrorClass(error),
        http_method: request.method,
        platform: "web_server",
        release: telemetry.release,
      },
    })
  } catch {
    // Reporting an error must never replace it with another one.
  }
}
