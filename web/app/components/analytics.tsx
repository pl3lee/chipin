import type { Telemetry } from "@chipin/core/telemetry"
import { Component } from "react"
import { useLocation, useRouteLoaderData } from "react-router"

import {
  canIdentify,
  hasOpenModal,
  REPLAY_CONSENT_EVENT,
  readReplayConsent,
  replayConsentKey,
  replayEligibleForSurface,
  sessionSample,
} from "~/lib/replay-consent"
import {
  createStartOnce,
  installClientErrorHandlers,
  setCurrentTelemetry,
} from "~/lib/telemetry-relay"
import type { Route } from "../+types/root"

let loadedClient = false
let clientPromise: Promise<typeof import("~/lib/analytics-browser")> | null =
  null

const loadClient = () => {
  clientPromise ??= import("~/lib/analytics-browser").then((client) => {
    loadedClient = true
    return client
  })
  return clientPromise
}

const needsPosthog = (telemetry: Telemetry | null): boolean =>
  telemetry !== null &&
  telemetry.provider === "posthog" &&
  (telemetry.events || telemetry.errors)

const needsReplay = (telemetry: Telemetry | null): boolean =>
  telemetry !== null &&
  telemetry.provider === "posthog" &&
  telemetry.replay_rate > 0

const localStorageOrNull = (): Storage | null => {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

const sessionStorageOrNull = (): Storage | null => {
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

export class AnalyticsBoot extends Component<{
  telemetry: Telemetry | null
}> {
  private configKey: string | null = null
  private stopCurrent: (() => void) | null = null

  componentDidMount() {
    this.start()
  }

  componentDidUpdate() {
    if (JSON.stringify(this.props.telemetry) === this.configKey) {
      return
    }
    this.stop()
    this.start()
  }

  componentWillUnmount() {
    this.stop()
  }

  private stop() {
    this.stopCurrent?.()
    this.stopCurrent = null
  }

  private start() {
    const configKey = JSON.stringify(this.props.telemetry)
    const stableTelemetry =
      configKey === "null" ? null : (JSON.parse(configKey) as Telemetry)
    this.configKey = configKey
    let active = true
    this.stopCurrent = () => {
      active = false
    }
    setCurrentTelemetry(stableTelemetry)
    if (stableTelemetry !== null) {
      installClientErrorHandlers()
    }
    if (needsPosthog(stableTelemetry)) {
      void loadClient().then((client) => {
        if (active) {
          client.startBrowserTelemetry(stableTelemetry)
        }
      })
      return
    }
    if (loadedClient && needsReplay(stableTelemetry)) {
      void loadClient().then((client) => {
        if (active && stableTelemetry !== null) {
          client.retainClientFor(stableTelemetry)
        }
      })
      return
    }
    if (
      loadedClient &&
      !needsPosthog(stableTelemetry) &&
      !needsReplay(stableTelemetry)
    ) {
      void loadClient().then((client) => {
        if (active) {
          client.startBrowserTelemetry(stableTelemetry)
        }
      })
    }
    // A replay-only config is owned by AnalyticsIdentify: boot must never
    // stop an eligible replay-only client it may have just started.
  }

  render() {
    return null
  }
}

type LocationSnapshot = {
  hash: string
  pathname: string
  search: string
}

const createReplayController = (
  telemetry: Telemetry | null,
  personId: string,
  getLocation: () => LocationSnapshot
) => {
  const identifyOnce = createStartOnce()
  let location = getLocation()
  let evaluateLocal: (() => void) | null = null

  return {
    evaluate(next: LocationSnapshot) {
      location = next
      evaluateLocal?.()
    },
    subscribe() {
      if (!needsReplay(telemetry) || telemetry === null) {
        return () => undefined
      }
      let active = true
      let latestSeq = 0
      let lastEligible: boolean | null = null
      const evaluate = () => {
        if (!active) {
          return
        }
        const { hash, pathname, search } = location
        const key = replayConsentKey(
          window.location.origin,
          telemetry.posthog_host,
          telemetry.posthog_token,
          personId
        )
        const eligible = replayEligibleForSurface(telemetry, {
          consented: readReplayConsent(localStorageOrNull(), key),
          hasModal: hasOpenModal(document),
          hash,
          pathname,
          sample: sessionSample(sessionStorageOrNull()),
          search,
          signedIn: personId !== "",
        })
        if (lastEligible === eligible) {
          return
        }
        lastEligible = eligible
        const seq = ++latestSeq
        if (!eligible) {
          identifyOnce.reset()
          if (!loadedClient) {
            return
          }
        }
        void loadClient().then((client) => {
          if (active && seq === latestSeq) {
            if (eligible && identifyOnce()) {
              client.setSessionReplayForConfig(telemetry, true)
              client.identifyBrowserTelemetry(personId)
            } else {
              client.setSessionReplayForConfig(telemetry, eligible)
            }
          }
        })
      }
      evaluateLocal = evaluate
      evaluate()
      const onConsent = () => evaluate()
      window.addEventListener(REPLAY_CONSENT_EVENT, onConsent)
      window.addEventListener("storage", onConsent)
      let lastModal = hasOpenModal(document)
      const observer = new MutationObserver(() => {
        const modal = hasOpenModal(document)
        if (modal !== lastModal) {
          lastModal = modal
          lastEligible = null
          evaluate()
        }
      })
      observer.observe(document.body, { childList: true, subtree: true })
      return () => {
        active = false
        if (evaluateLocal === evaluate) {
          evaluateLocal = null
        }
        lastEligible = null
        identifyOnce.reset()
        window.removeEventListener(REPLAY_CONSENT_EVENT, onConsent)
        window.removeEventListener("storage", onConsent)
        observer.disconnect()
        if (loadedClient) {
          void loadClient().then((client) => {
            client.setSessionReplayForConfig(telemetry, false)
          })
        }
      }
    },
  }
}

type IdentifyLifecycleProps = {
  hash: string
  pathname: string
  personId: string
  search: string
  telemetry: Telemetry | null
}

// AnalyticsIdentify names the signed-in person, and runs masked session
// replay only on safe surfaces while consent, sampling and this person allow.
export function AnalyticsIdentify({ personId }: { personId: string }) {
  const telemetry = useServerTelemetry()
  const location = useLocation()
  return (
    <AnalyticsIdentifyLifecycle
      hash={location.hash}
      pathname={location.pathname}
      personId={personId}
      search={location.search}
      telemetry={telemetry}
    />
  )
}

class AnalyticsIdentifyLifecycle extends Component<IdentifyLifecycleProps> {
  private telemetryKey: string | null = null
  private telemetry: Telemetry | null = null
  private location: LocationSnapshot = {
    hash: "",
    pathname: "",
    search: "",
  }
  private identifyCleanup: (() => void) | null = null
  private replay: ReturnType<typeof createReplayController> | null = null
  private replayCleanup: (() => void) | null = null

  componentDidMount() {
    this.syncTelemetry()
    this.location = this.currentLocation()
    this.startIdentify()
    this.startReplay()
  }

  componentDidUpdate(previous: IdentifyLifecycleProps) {
    const telemetryChanged = this.syncTelemetry()
    const personChanged = previous.personId !== this.props.personId
    if (telemetryChanged || personChanged) {
      this.stopIdentify()
      this.stopReplay()
      this.location = this.currentLocation()
      this.startIdentify()
      this.startReplay()
      return
    }
    const next = this.currentLocation()
    if (
      next.hash !== this.location.hash ||
      next.pathname !== this.location.pathname ||
      next.search !== this.location.search
    ) {
      this.location = next
      this.replay?.evaluate(this.location)
    }
  }

  componentWillUnmount() {
    this.stopIdentify()
    this.stopReplay()
  }

  private currentLocation(): LocationSnapshot {
    return {
      hash: this.props.hash,
      pathname: this.props.pathname,
      search: this.props.search,
    }
  }

  private syncTelemetry() {
    const nextKey = JSON.stringify(this.props.telemetry)
    if (nextKey === this.telemetryKey) {
      return false
    }
    this.telemetryKey = nextKey
    this.telemetry =
      nextKey === "null" ? null : (JSON.parse(nextKey) as Telemetry)
    return true
  }

  private startIdentify() {
    const telemetry = this.telemetry
    const { personId } = this.props
    if (!needsPosthog(telemetry) || telemetry === null) {
      return
    }
    let active = true
    let identified = false
    const maybeIdentify = () => {
      if (!active) {
        return
      }
      const key = replayConsentKey(
        window.location.origin,
        telemetry.posthog_host,
        telemetry.posthog_token,
        personId
      )
      const consented = readReplayConsent(localStorageOrNull(), key)
      if (!canIdentify(telemetry, consented)) {
        return
      }
      void loadClient().then((client) => {
        if (active) {
          client.identifyBrowserTelemetry(personId)
          identified = true
        }
      })
    }
    maybeIdentify()
    window.addEventListener(REPLAY_CONSENT_EVENT, maybeIdentify)
    this.identifyCleanup = () => {
      active = false
      window.removeEventListener(REPLAY_CONSENT_EVENT, maybeIdentify)
      if (identified) {
        void loadClient().then((client) => {
          client.resetBrowserTelemetry(telemetry)
        })
      }
    }
  }

  private stopIdentify() {
    this.identifyCleanup?.()
    this.identifyCleanup = null
  }

  private startReplay() {
    const telemetry = this.telemetry
    const { personId } = this.props
    const replay = createReplayController(
      telemetry,
      personId,
      () => this.location
    )
    this.replay = replay
    this.replayCleanup = replay.subscribe()
  }

  private stopReplay() {
    this.replayCleanup?.()
    this.replayCleanup = null
    this.replay = null
  }

  render() {
    return null
  }
}

const useServerTelemetry = (): Telemetry | null =>
  useRouteLoaderData<Route.ComponentProps["loaderData"]>("root")?.telemetry ??
  null

export const forgetPersonAnalytics = (): void => {
  if (!loadedClient) {
    return
  }
  void loadClient().then((client) => {
    client.resetBrowserTelemetry()
  })
}
