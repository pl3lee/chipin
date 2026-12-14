import type { Telemetry } from "@chipin/core/telemetry"
import PostHog, { PostHogPersistedProperty } from "posthog-react-native"

import packageJson from "../../package.json"
import { isVerifiedNativeReplayBuild } from "./replay"
import { invalidateReports, reportTelemetry } from "./report"
import { sanitizeError } from "./sanitize"

const APP_VERSION: string = packageJson.version

type FetchOptions = Parameters<PostHog["fetch"]>[1]
type FetchResponse = Awaited<ReturnType<PostHog["fetch"]>>

// GuardedPostHog: reset() preserves the SDK queues and optOut only gates new
// events, so a detached instance's timers and AppState listener could still
// flush pending batches to the previous host. Once detached, every fetch the
// SDK attempts is answered locally and nothing reaches the network.
class GuardedPostHog extends PostHog {
  detached = false

  override async fetch(
    url: string,
    options: FetchOptions
  ): Promise<FetchResponse> {
    if (this.detached) {
      return {
        json: async () => ({}),
        status: 204,
        text: async () => "",
      }
    }
    return super.fetch(url, options)
  }
}

let instance: GuardedPostHog | null = null
let instanceKey = ""
let instanceProjectKey = ""
// The native recorder is a process singleton configured by the first client
// that starts it (the SDK clears its native owner only on shutdown, which
// also drains queues this app must discard). Once one project has owned it in
// this launch, another project never starts recording here: replay fails
// closed on a server switch until the app restarts.
let nativeReplayProjectKey = ""
let activeConfig: Telemetry | null = null
let identifiedPersonId = ""
let replayWanted = false
let replayGeneration = 0

const swallow = (error: unknown): void => {
  void error
}

type GlobalHandler = (error: unknown, isFatal?: boolean) => void

type ErrorUtilsLike = {
  getGlobalHandler?: () => GlobalHandler | null
  setGlobalHandler?: (handler: GlobalHandler) => void
}

type HermesInternalLike = {
  enablePromiseRejectionTracker?: (options: {
    allRejections: boolean
    onHandled: () => void
    onUnhandled: (id: number, error: unknown) => void
  }) => void
  hasPromise?: () => boolean
}

let handlersInstalled = false
let previousHandler: GlobalHandler | null = null
let restoreHandlers: (() => void) | null = null

// reportException sends one error through the active destination only: a
// sanitized SDK exception for PostHog errors, the relay's unexpected_error
// for OTLP errors. It never throws, whatever the transport does.
export const reportException = (error: unknown): void => {
  const config = activeConfig
  if (config === null || !config.errors) {
    return
  }
  try {
    if (config.provider === "posthog") {
      const client = instance
      if (client === null) {
        return
      }
      client.captureException(sanitizeError(error), {
        app_version: APP_VERSION,
        application: "chipin",
        environment: config.environment,
        release: config.release,
      })
      return
    }
    if (config.provider === "otlp") {
      void reportTelemetry("unexpected_error").catch(swallow)
    }
  } catch {
    // A failed exception report never breaks the app.
  }
}

const stopCurrentClient = (): void => {
  // Synchronous invalidation first: no snapshot from the ending session can
  // send after this point, even before the SDK teardown below runs.
  invalidateReports()
  const client = instance
  instance = null
  instanceKey = ""
  instanceProjectKey = ""
  identifiedPersonId = ""
  replayWanted = false
  replayGeneration += 1
  if (client === null) {
    return
  }
  client.detached = true
  // Detach first, then stop, all in this synchronous block: no AppState
  // callback can interleave, and optOut runs last because reset() clears the
  // opt-out. The detached instance stays opted out, so its stale AppState
  // listener can neither capture nor flush to the previous host.
  try {
    void client.stopSessionRecording().catch(swallow)
  } catch {
    // Stopping a recorder must never break a server switch.
  }
  // reset() unconditionally preserves these queues, so discard them by their
  // persisted names first: a pending batch must never be sent after disposal.
  try {
    for (const queue of [
      PostHogPersistedProperty.Queue,
      PostHogPersistedProperty.LogsQueue,
      PostHogPersistedProperty.AiQueue,
      PostHogPersistedProperty.AiCaptureQueue,
    ]) {
      try {
        client.setPersistedProperty(queue, null)
      } catch {
        // The detached fetch guard still blocks any send.
      }
    }
  } catch {
    // The detached fetch guard still blocks any send.
  }
  try {
    client.reset()
  } catch {
    // The instance is already detached.
  }
  try {
    void client.optOut().catch(swallow)
  } catch {
    // The instance is already detached.
  }
}

// stopTelemetry tears the SDK down synchronously. Session teardown calls it
// before any server change, sign-out or account deletion proceeds.
export const stopTelemetry = (): void => {
  activeConfig = null
  stopCurrentClient()
}

const needsSdk = (config: Telemetry, replayReady: boolean): boolean =>
  config.provider === "posthog" &&
  config.posthog_host !== "" &&
  config.posthog_token !== "" &&
  // A replay-only server creates no SDK until consent and sampling say this
  // session may record, and only in a build whose native replay was verified:
  // nothing is initialized or identified before consent.
  (config.events ||
    config.errors ||
    (config.replay_rate > 0 && replayReady && isVerifiedNativeReplayBuild()))

// configureTelemetry replaces the running SDK whenever the active server's
// telemetry changes. The new client is built in memory with every automatic
// capture off; exceptions reach it only through reportException above.
export const configureTelemetry = (
  config: Telemetry | null,
  opts?: { replayReady?: boolean }
): void => {
  activeConfig = config
  if (config === null || !needsSdk(config, opts?.replayReady === true)) {
    stopCurrentClient()
    return
  }
  const key = [
    config.posthog_host,
    config.posthog_token,
    config.release,
    config.environment,
    String(config.events),
    String(config.errors),
    String(config.replay_rate),
  ].join("\u0000")
  if (instance !== null && instanceKey === key) {
    return
  }
  stopCurrentClient()
  instanceKey = key
  instanceProjectKey = `${config.posthog_host}\u0000${config.posthog_token}`
  let client: GuardedPostHog
  try {
    client = new GuardedPostHog(config.posthog_token, {
      captureAppLifecycleEvents: false,
      capturePushNotificationSubscriptions: false,
      disableGeoip: true,
      // No flag evaluation requests: manual replay gates on the separate
      // remote-config answer, which still loads, and this app reads no flags.
      disableRemoteFeatureFlags: true,
      enableSessionReplay: false,
      errorTracking: {
        autocapture: {
          console: false,
          nativeCrashes: false,
          uncaughtExceptions: false,
          unhandledRejections: false,
        },
      },
      host: config.posthog_host,
      personProfiles: "identified_only",
      persistence: "memory",
      rageClickConfig: { enabled: false },
      sessionReplayConfig: {
        captureLog: false,
        captureNetworkTelemetry: false,
        captureTouches: false,
        maskAllImages: true,
        maskAllSandboxedViews: true,
        maskAllTextInputs: true,
      },
    })
  } catch {
    instanceKey = ""
    instanceProjectKey = ""
    return
  }
  instance = client
  try {
    void client
      .register({
        app_version: APP_VERSION,
        application: "chipin",
        environment: config.environment,
        release: config.release,
      })
      .catch(swallow)
  } catch {
    // Super properties are best effort; capture stays sanitized without them.
  }
}

export const identifyTelemetry = (personId: string): void => {
  const client = instance
  if (client === null || personId === "" || personId === identifiedPersonId) {
    return
  }
  identifiedPersonId = personId
  try {
    client.identify(personId)
  } catch {
    identifiedPersonId = ""
  }
}

export const resetTelemetryIdentity = (): void => {
  identifiedPersonId = ""
  try {
    instance?.reset()
  } catch {
    // Nothing to forget on a detached client.
  }
}

// setReplayRecording drives the recorder manually. A start that resolves
// after a stop (or after teardown swaps the client) is undone on that client.
export const setReplayRecording = (active: boolean): void => {
  replayGeneration += 1
  const generation = replayGeneration
  replayWanted = active
  const client = instance
  if (client === null) {
    return
  }
  if (!active) {
    try {
      void client.stopSessionRecording().catch(swallow)
    } catch {
      // Stopping must never break navigation.
    }
    return
  }
  if (!isVerifiedNativeReplayBuild()) {
    // Standard builds never record, whatever the server advertises.
    return
  }
  if (
    nativeReplayProjectKey !== "" &&
    nativeReplayProjectKey !== instanceProjectKey
  ) {
    // The native recorder belongs to an earlier project in this launch and
    // cannot be reliably handed over. Fail closed: no recording at all.
    return
  }
  nativeReplayProjectKey = instanceProjectKey
  try {
    void client
      .startSessionRecording(false)
      .then(() => {
        if (
          generation !== replayGeneration ||
          !replayWanted ||
          instance !== client
        ) {
          void client.stopSessionRecording().catch(swallow)
        }
      })
      .catch(swallow)
  } catch {
    // Recording is optional; its failure changes nothing for the person.
  }
}

// installExceptionHandlers installs the one global handler pair for the app.
// It is installed once and only reads the active config at fire time, so a
// server switch never stacks a previous server's handler or queue. The
// previous handler still runs, so default crash behavior is preserved.
export const installExceptionHandlers = (): (() => void) => {
  if (restoreHandlers !== null) {
    return restoreHandlers
  }
  if (handlersInstalled) {
    return () => undefined
  }
  handlersInstalled = true
  const globalRecord = globalThis as Record<string, unknown>
  const errorUtils = globalRecord.ErrorUtils as ErrorUtilsLike | undefined
  let uninstallErrorUtils: (() => void) | null = null
  try {
    if (
      errorUtils !== undefined &&
      typeof errorUtils.setGlobalHandler === "function"
    ) {
      previousHandler =
        typeof errorUtils.getGlobalHandler === "function"
          ? errorUtils.getGlobalHandler()
          : null
      const utils = errorUtils
      const handler: GlobalHandler = (error, isFatal) => {
        try {
          reportException(error)
        } catch {
          // Reporting never replaces the previous handler.
        }
        if (previousHandler !== null && previousHandler !== handler) {
          previousHandler(error, isFatal)
        }
      }
      utils.setGlobalHandler?.(handler)
      uninstallErrorUtils = () => {
        try {
          if (
            typeof utils.getGlobalHandler === "function" &&
            utils.getGlobalHandler() === handler &&
            typeof utils.setGlobalHandler === "function"
          ) {
            utils.setGlobalHandler(previousHandler ?? (() => undefined))
          }
        } catch {
          // Restoring is best effort.
        }
      }
    }
  } catch {
    uninstallErrorUtils = null
  }

  try {
    const hermes = globalRecord.HermesInternal as HermesInternalLike | undefined
    // Development builds keep the platform's own rejection tracker (with its
    // redbox reporting); production installs ours.
    if (
      globalRecord.__DEV__ !== true &&
      hermes !== undefined &&
      typeof hermes.enablePromiseRejectionTracker === "function" &&
      (typeof hermes.hasPromise !== "function" || hermes.hasPromise())
    ) {
      hermes.enablePromiseRejectionTracker({
        allRejections: true,
        onHandled: () => undefined,
        onUnhandled: (_id, error) => {
          try {
            reportException(error)
          } catch {
            // Reporting never breaks the rejection path.
          }
        },
      })
    }
  } catch {
    // Rejection tracking is best effort where Hermes does not offer it.
  }

  restoreHandlers = () => {
    uninstallErrorUtils?.()
    handlersInstalled = false
    restoreHandlers = null
    previousHandler = null
  }
  return restoreHandlers
}
