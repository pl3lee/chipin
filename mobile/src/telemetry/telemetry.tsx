import { replayEligible } from "@chipin/core/telemetry"
import { usePathname } from "expo-router"
import { useEffect, useMemo, useRef } from "react"

import { useGetV1Me } from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { setBeforeServerAdopt } from "@/session/store"
import { useSession } from "@/session/use-session"

import {
  configureTelemetry,
  identifyTelemetry,
  installExceptionHandlers,
  resetTelemetryIdentity,
  setReplayRecording,
  stopTelemetry,
} from "./client"
import { bindReplayConsentScope, useReplayConsent } from "./consent"
import { isReplayRouteAllowed, useModalOpen } from "./replay"

// TelemetryProvider wires the connected server's discovery answer to the
// client: it starts the SDK only while signed in, identifies the internal
// person id, binds replay consent to this server and person, samples once
// per session and records only on the home and main Settings surfaces.
export function TelemetryProvider() {
  const session = useSession()
  const pathname = usePathname()
  const modalOpen = useModalOpen()
  const consent = useReplayConsent()
  const signedIn = session.token !== null
  const meQuery = useGetV1Me({
    query: { enabled: signedIn, retry: false },
  })
  const personId = successData(meQuery.data?.data)?.id ?? null
  const origin = session.origin
  const config = session.telemetry

  const sample = useRef<{ personId: string; sample: number }>({
    personId: "",
    sample: 1,
  })

  useEffect(() => installExceptionHandlers(), [])

  useEffect(() => {
    setBeforeServerAdopt(stopTelemetry)
    return () => {
      setBeforeServerAdopt(null)
    }
  }, [])

  // The sample is drawn once per person during render, so every render for
  // this person reads the same value.
  const sampleKey = personId ?? ""
  if (sample.current.personId !== sampleKey) {
    sample.current = { personId: sampleKey, sample: Math.random() }
  }

  // Consent and sampling gate SDK creation itself on a replay-only server:
  // replayReady is the route-independent eligibility, computed below from
  // the same consent and sample the recording effect uses.
  const destination = useMemo(
    () =>
      config !== null && config.provider === "posthog"
        ? { host: config.posthog_host, token: config.posthog_token }
        : null,
    [config]
  )
  const consented =
    consent?.consented === true &&
    consent.origin === origin &&
    consent.personId === personId &&
    consent.host === (destination?.host ?? "") &&
    consent.token === (destination?.token ?? "")
  const replayReady = replayEligible(config, consented, sample.current.sample)

  useEffect(() => {
    if (!signedIn) {
      configureTelemetry(null)
      resetTelemetryIdentity()
      return
    }
    configureTelemetry(config, { replayReady })
    if (personId !== null && personId !== "") {
      identifyTelemetry(personId)
    }
  }, [config, personId, replayReady, signedIn])

  useEffect(() => {
    void bindReplayConsentScope(
      origin,
      signedIn ? personId : null,
      signedIn ? destination : null
    )
  }, [destination, origin, personId, signedIn])

  const recording =
    signedIn &&
    replayReady &&
    isReplayRouteAllowed(pathname, { modalOpen, signedIn })

  useEffect(() => {
    setReplayRecording(recording)
  }, [recording])

  return null
}
