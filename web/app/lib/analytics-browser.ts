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
  _requestQueue?: unknown
  _retryQueue?: unknown
  captureException: (error: Error, properties?: Record<string, unknown>) => void
  identify: (personId: string) => void
  has_opted_out_capturing?: () => boolean
  opt_in_capturing?: (options?: { captureEventName?: boolean }) => void
  opt_out_capturing?: () => void
  register?: (properties: Record<string, unknown>) => void
  sessionRecording?: {
    dispose?: (options?: { discardBufferedEvents?: boolean }) => void
  }
  sessionRecordingStarted: () => boolean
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

type QueueInternals = {
  _clearFlushTimeout?: () => void
  _isPaused?: boolean
  _isPolling?: boolean
  _poller?: unknown
  _queue?: unknown[]
}

const clearQueue = (queue: unknown): void => {
  if (typeof queue !== "object" || queue === null) {
    return
  }
  const internals = queue as QueueInternals
  try {
    internals._clearFlushTimeout?.()
  } catch {
    // Clearing continues below.
  }
  if (internals._poller !== undefined) {
    clearTimeout(internals._poller as ReturnType<typeof setTimeout>)
    internals._poller = undefined
  }
  if (Array.isArray(internals._queue)) {
    internals._queue.length = 0
  }
  internals._isPaused = true
  internals._isPolling = false
}

// Discard a client without letting it send anything else: opt out first so
// capture becomes a no-op synchronously, drop buffered recorder events,
// then empty both queues. shutdown() must never be used for this: it
// unloads pending request and retry queues as beacons to the old host.
// reset() is equally unsafe: it flushes the recorder before clearing.
const discardClient = (stale: BrowserClient): void => {
  try {
    stale.opt_out_capturing?.()
  } catch {
    // Discarding continues below.
  }
  try {
    stale.sessionRecording?.dispose?.({ discardBufferedEvents: true })
  } catch {
    // Discarding continues below.
  }
  try {
    stale.stopSessionRecording()
  } catch {
    // Discarding continues below.
  }
  clearQueue(stale._requestQueue)
  clearQueue(stale._retryQueue)
}

const stopClient = (): void => {
  if (client === null) {
    return
  }
  discardClient(client)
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
      advanced_disable_flags: true,
      api_host: config.posthog_host,
      autocapture: false,
      before_send: (event) => {
        if (event.event === "$opt_in" || event.event === "$opt_out") {
          return null
        }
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
      persistence: "memory",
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
  try {
    // posthog-js stores opt-out per token in localStorage
    // (__ph_opt_in_out_<token>), so the next init for that token starts
    // opted out; opt back in without capturing an $opt_in event.
    if (client.has_opted_out_capturing?.()) {
      client.opt_in_capturing?.({ captureEventName: false })
    }
  } catch {
    // The SDK fails closed on its own if this is unavailable.
  }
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

export const retainClientFor = (config: Telemetry): void => {
  if (client === null || activeConfig === null) {
    return
  }
  if (configKey(activeConfig) === configKey(config)) {
    return
  }
  stopBrowserTelemetry()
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

export const resetBrowserTelemetry = (owner?: Telemetry): void => {
  if (
    owner !== undefined &&
    (activeConfig === null || configKey(activeConfig) !== configKey(owner))
  ) {
    return
  }
  const remembered = activeConfig
  stopBrowserTelemetry()
  lastFingerprint = ""
  if (
    remembered !== null &&
    remembered.provider === "posthog" &&
    (remembered.events || remembered.errors)
  ) {
    startClient(remembered)
  }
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
        // With flags disabled no remote replay config is ever fetched, and
        // the recorder refuses to start without one in persistence. Seed a
        // minimal local one: enabled, our operator sample rate, and no
        // server masking or network fields, so the explicit client masking
        // in init is the only masking that applies.
        try {
          client.register?.({
            $session_recording_remote_config: {
              cache_timestamp: Date.now(),
              enabled: true,
              sampleRate: activeConfig?.replay_rate,
            },
          })
        } catch {
          // Recording start below still attempts; the SDK fails closed.
        }
        client.startSessionRecording(true)
      }
    } else {
      client.stopSessionRecording()
    }
  } catch {
    // Replay is optional; a recorder failure must not break the app.
  }
}
