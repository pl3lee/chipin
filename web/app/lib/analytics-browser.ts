import type { Telemetry } from "@chipin/core/telemetry"
import posthog from "posthog-js/full/no-external"

import {
  REDACTED_URL,
  redactSnapshotMetadata,
  sanitizedError,
  scrubProperties,
} from "~/lib/telemetry-redaction"
import { setExceptionSink } from "~/lib/telemetry-relay"

type BrowserClient = {
  captureException: (error: Error, properties?: Record<string, unknown>) => void
  identify: (personId: string) => void
  reset: () => void
  sessionRecordingStarted: () => boolean
  shutdown: () => Promise<unknown> | undefined
  startSessionRecording: (override?: boolean | object) => void
  stopSessionRecording: () => void
}

let client: BrowserClient | null = null
let clientKey = ""
let clientCount = 0
let activeConfig: Telemetry | null = null
let lastFingerprint = ""

const configKey = (config: Telemetry): string =>
  `${config.provider}|${config.posthog_host}|${config.posthog_token}|${config.events}|${config.errors}|${config.replay_rate}|${config.environment}|${config.release}`

const stopClient = (): void => {
  if (client === null) {
    return
  }
  try {
    client.stopSessionRecording()
  } catch {
    // Stopping must never break sign-out or a server switch.
  }
  try {
    client.reset()
  } catch {
    // Discard below regardless.
  }
  try {
    void client.shutdown()
  } catch {
    // Discard below regardless.
  }
  client = null
  clientKey = ""
}

export const captureBrowserError = (error: unknown): void => {
  try {
    const config = activeConfig
    if (config === null || !config.errors || config.provider === "off") {
      return
    }
    const clean = sanitizedError(error)
    const fingerprint = `${clean.name}:${clean.stack ?? ""}`
    if (fingerprint === lastFingerprint) {
      return
    }
    lastFingerprint = fingerprint
    if (config.provider === "posthog") {
      client?.captureException(clean, {
        application: "chipin",
        environment: config.environment,
        error_class: clean.name,
        platform: "web",
        release: config.release,
      })
      return
    }
    // OTLP errors are relayed by the light client-error handlers; the
    // PostHog sink above only handles the PostHog provider.
  } catch {
    // Reporting must never replace the original failure.
  }
}

const startClient = (config: Telemetry): void => {
  activeConfig = config
  lastFingerprint = ""
  const key = configKey(config)
  if (client !== null && clientKey === key) {
    return
  }
  stopClient()
  clientCount += 1
  const started = posthog.init(
    config.posthog_token,
    {
      api_host: config.posthog_host,
      autocapture: false,
      before_send: (event) => {
        const snapshot = event.properties?.$snapshot_data
        if (event.event === "$snapshot" && !Array.isArray(snapshot)) {
          return null
        }
        const topLevel = event as unknown as Record<string, unknown>
        delete topLevel.$set
        delete topLevel.$set_once
        if (event.properties) {
          event.properties = scrubProperties(event.properties) as Record<
            string,
            unknown
          >
          if (snapshot !== undefined && event.event !== "$snapshot") {
            delete event.properties.$snapshot_data
          }
          if (event.event === "$snapshot" && Array.isArray(snapshot)) {
            redactSnapshotMetadata(snapshot)
            event.properties.$snapshot_data = snapshot
          }
          event.properties.token = config.posthog_token
          event.properties.application = "chipin"
          const message = event.properties.$exception_message
          if (
            typeof message === "string" &&
            /token|secret|https?:\/\//iu.test(message)
          ) {
            event.properties.$exception_message = "Error"
          }
        }
        return event
      },
      capture_dead_clicks: false,
      capture_exceptions: false,
      capture_pageleave: false,
      capture_pageview: false,
      capture_performance: false,
      disable_conversations: true,
      disable_external_dependency_loading: true,
      disable_product_tours: true,
      disable_session_recording: true,
      disable_surveys: true,
      enable_heatmaps: false,
      enable_recording_console_log: false,
      get_current_url: () => REDACTED_URL,
      mask_all_element_attributes: true,
      mask_all_text: true,
      person_profiles: "identified_only",
      save_campaign_params: false,
      save_referrer: false,
      session_recording: {
        // Maximum masking at the recorder boundary, independent of the
        // autocapture masks above: every element attribute (href, src, id,
        // class, style), every text node and every input is masked, media,
        // form fields and dialogs are blocked outright, and events stay
        // uncompressed so snapshot metadata can be redacted before sending.
        // Explicit false values win over remote config, so a project setting
        // cannot re-enable network payloads, console logs or JSON-LD.
        blockSelector:
          'img, video, canvas, iframe, embed, object, input, textarea, select, [role="dialog"], dialog',
        captureCanvas: { recordCanvas: false },
        captureJsonLd: false,
        compress_events: false,
        maskAllElementAttributes: true,
        maskAllInputs: true,
        maskTextSelector: "*",
        maskCapturedNetworkRequestFn: (data) => {
          const record = data as unknown as Record<string, unknown>
          const keys = Object.keys(record)
          const urlOnlyCall =
            keys.length <= 2 && ("name" in record || "url" in record)
          return urlOnlyCall
            ? ({ name: REDACTED_URL } as unknown as typeof data)
            : null
        },
        recordBody: false,
        recordHeaders: false,
        streamNetworkBody: false,
      },
    },
    `chipin_${clientCount}`
  ) as unknown as BrowserClient
  client = started
  clientKey = key
  setExceptionSink((error) => {
    if (activeConfig?.provider !== "posthog" || !activeConfig.errors) {
      return false
    }
    captureBrowserError(error)
    return true
  })
}

export const startBrowserTelemetry = (config: Telemetry | null): void => {
  if (
    config === null ||
    config.provider !== "posthog" ||
    (!config.events && !config.errors)
  ) {
    stopClient()
    setExceptionSink(null)
    activeConfig = config
    return
  }
  startClient(config)
}

export const stopBrowserTelemetry = (): void => {
  activeConfig = null
  stopClient()
  setExceptionSink(null)
}

export const identifyBrowserTelemetry = (personId: string): void => {
  try {
    client?.identify(personId)
  } catch {
    // Identity is best-effort; the app must keep working.
  }
}

export const resetBrowserTelemetry = (): void => {
  try {
    client?.stopSessionRecording()
  } catch {
    // Reset below still runs.
  }
  try {
    client?.reset()
  } catch {
    // Nothing else to do.
  }
  lastFingerprint = ""
}

export const setSessionReplayForConfig = (
  config: Telemetry,
  active: boolean
): void => {
  if (active) {
    if (config.provider === "posthog") {
      startClient(config)
    }
    setSessionReplay(true)
    return
  }
  setSessionReplay(false)
  if (
    config.provider === "posthog" &&
    !config.events &&
    !config.errors &&
    client !== null
  ) {
    stopBrowserTelemetry()
  }
}

export const setSessionReplay = (active: boolean): void => {
  try {
    if (client === null) {
      return
    }
    if (active) {
      if (!client.sessionRecordingStarted()) {
        client.startSessionRecording(true)
      }
    } else {
      client.stopSessionRecording()
    }
  } catch {
    // Replay is optional; a recorder failure must not break the app.
  }
}
