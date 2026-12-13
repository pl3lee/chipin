import type { Telemetry } from "@chipin/core/telemetry"
import { useEffect, useLayoutEffect, useMemo, useRef } from "react"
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

const useIsomorphicLayoutEffect =
  typeof window === "undefined" ? useEffect : useLayoutEffect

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

export function AnalyticsBoot({ telemetry }: { telemetry: Telemetry | null }) {
  // Equivalent loader data arrives as a fresh object on revalidation;
  // effects key on the serialized config so only a real change restarts.
  const serialized = JSON.stringify(telemetry)
  const stableTelemetry = useMemo<Telemetry | null>(
    () =>
      serialized === "null" ? null : (JSON.parse(serialized) as Telemetry),
    [serialized]
  )
  const latest = useRef(JSON.stringify(stableTelemetry))
  useEffect(() => {
    const wanted = JSON.stringify(stableTelemetry)
    latest.current = wanted
    setCurrentTelemetry(stableTelemetry)
    if (stableTelemetry !== null) {
      installClientErrorHandlers()
    }
    if (needsPosthog(stableTelemetry)) {
      void loadClient().then((client) => {
        if (latest.current === wanted) {
          client.startBrowserTelemetry(stableTelemetry)
        }
      })
      return
    }
    if (loadedClient && needsReplay(stableTelemetry)) {
      void loadClient().then((client) => {
        if (latest.current === wanted && stableTelemetry !== null) {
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
        if (latest.current === wanted) {
          client.startBrowserTelemetry(stableTelemetry)
        }
      })
    }
    // A replay-only config is owned by AnalyticsIdentify: boot must never
    // stop an eligible replay-only client it may have just started.
  }, [stableTelemetry])
  return null
}

// AnalyticsIdentify names the signed-in person, and runs masked session
// replay only on safe surfaces while consent, sampling and this person allow.
export function AnalyticsIdentify({ personId }: { personId: string }) {
  const rawTelemetry = useServerTelemetry()
  const serializedTelemetry = JSON.stringify(rawTelemetry)
  const telemetry = useMemo<Telemetry | null>(
    () =>
      serializedTelemetry === "null"
        ? null
        : (JSON.parse(serializedTelemetry) as Telemetry),
    [serializedTelemetry]
  )
  const location = useLocation()
  const identifyOnceRef = useRef(createStartOnce())
  const lastEligibleRef = useRef<boolean | null>(null)
  const evaluateRef = useRef<(() => void) | null>(null)
  const locationRef = useRef({
    hash: location.hash,
    pathname: location.pathname,
    search: location.search,
  })
  locationRef.current = {
    hash: location.hash,
    pathname: location.pathname,
    search: location.search,
  }

  useEffect(() => {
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
    return () => {
      active = false
      window.removeEventListener(REPLAY_CONSENT_EVENT, maybeIdentify)
      if (identified) {
        void loadClient().then((client) => {
          client.resetBrowserTelemetry(telemetry)
        })
      }
    }
  }, [personId, telemetry])

  useIsomorphicLayoutEffect(() => {
    evaluateRef.current?.()
  }, [location.hash, location.pathname, location.search])

  useIsomorphicLayoutEffect(() => {
    if (!needsReplay(telemetry) || telemetry === null) {
      return
    }
    let active = true
    let latestSeq = 0
    const evaluate = () => {
      if (!active) {
        return
      }
      const { hash, pathname, search } = locationRef.current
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
      if (lastEligibleRef.current === eligible) {
        return
      }
      lastEligibleRef.current = eligible
      const seq = ++latestSeq
      if (!eligible) {
        identifyOnceRef.current.reset()
        if (!loadedClient) {
          return
        }
      }
      void loadClient().then((client) => {
        if (active && seq === latestSeq) {
          if (eligible && identifyOnceRef.current()) {
            client.setSessionReplayForConfig(telemetry, true)
            client.identifyBrowserTelemetry(personId)
          } else {
            client.setSessionReplayForConfig(telemetry, eligible)
          }
        }
      })
    }
    evaluateRef.current = evaluate
    evaluate()
    const onConsent = () => evaluate()
    window.addEventListener(REPLAY_CONSENT_EVENT, onConsent)
    window.addEventListener("storage", onConsent)
    let lastModal = hasOpenModal(document)
    const observer = new MutationObserver(() => {
      const modal = hasOpenModal(document)
      if (modal !== lastModal) {
        lastModal = modal
        lastEligibleRef.current = null
        evaluate()
      }
    })
    observer.observe(document.body, { childList: true, subtree: true })
    return () => {
      active = false
      if (evaluateRef.current === evaluate) {
        evaluateRef.current = null
      }
      lastEligibleRef.current = null
      identifyOnceRef.current.reset()
      window.removeEventListener(REPLAY_CONSENT_EVENT, onConsent)
      window.removeEventListener("storage", onConsent)
      observer.disconnect()
      if (loadedClient) {
        void loadClient().then((client) => {
          client.setSessionReplayForConfig(telemetry, false)
        })
      }
    }
  }, [personId, telemetry])

  return null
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
