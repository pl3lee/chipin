import type { Telemetry } from "@chipin/core/telemetry"
import { replayEligible } from "@chipin/core/telemetry"

import { setBeforeServerAdopt } from "@/session/store"

import {
  configureTelemetry,
  identifyTelemetry,
  installExceptionHandlers,
  resetTelemetryIdentity,
  setReplayRecording,
  stopTelemetry,
} from "./client"
import {
  bindReplayConsentScope,
  type ReplayConsent,
  type ReplayDestination,
} from "./consent"
import { isReplayRouteAllowed } from "./replay"

export type TelemetryRuntimeProps = {
  config: Telemetry | null
  consent: ReplayConsent | null
  modalOpen: boolean
  origin: string | null
  pathname: string | null
  personId: string | null
  signedIn: boolean
}

export type TelemetryRuntime = {
  mount: (props: TelemetryRuntimeProps) => void
  unmount: () => void
  update: (props: TelemetryRuntimeProps) => void
}

type DerivedTelemetry = {
  config: Telemetry | null
  destination: ReplayDestination | null
  origin: string | null
  personId: string | null
  recording: boolean
  replayReady: boolean
  signedIn: boolean
}

const UNSET = Symbol("destination-config-unset")

export const createTelemetryRuntime = (): TelemetryRuntime => {
  let mounted = false
  let uninstallExceptionHandlers: (() => void) | null = null
  let last: DerivedTelemetry | null = null
  let destinationConfig: Telemetry | null | typeof UNSET = UNSET
  let destination: ReplayDestination | null = null
  let sample = { personId: "", value: 1 }

  const destinationFor = (
    config: Telemetry | null
  ): ReplayDestination | null => {
    if (destinationConfig !== config) {
      destinationConfig = config
      destination =
        config !== null && config.provider === "posthog"
          ? { host: config.posthog_host, token: config.posthog_token }
          : null
    }
    return destination
  }

  const derive = (props: TelemetryRuntimeProps): DerivedTelemetry => {
    const sampleKey = props.personId ?? ""
    if (sample.personId !== sampleKey) {
      sample = { personId: sampleKey, value: Math.random() }
    }
    const currentDestination = destinationFor(props.config)
    const consented =
      props.consent?.consented === true &&
      props.consent.origin === props.origin &&
      props.consent.personId === props.personId &&
      props.consent.host === (currentDestination?.host ?? "") &&
      props.consent.token === (currentDestination?.token ?? "")
    const replayReady = replayEligible(props.config, consented, sample.value)
    const recording =
      props.signedIn &&
      replayReady &&
      isReplayRouteAllowed(props.pathname, {
        modalOpen: props.modalOpen,
        signedIn: props.signedIn,
      })
    return {
      config: props.config,
      destination: currentDestination,
      origin: props.origin,
      personId: props.personId,
      recording,
      replayReady,
      signedIn: props.signedIn,
    }
  }

  const apply = (props: TelemetryRuntimeProps, initial: boolean) => {
    const current = derive(props)
    const previous = initial ? null : last
    if (
      initial ||
      previous === null ||
      previous.config !== current.config ||
      previous.personId !== current.personId ||
      previous.replayReady !== current.replayReady ||
      previous.signedIn !== current.signedIn
    ) {
      if (!current.signedIn) {
        configureTelemetry(null)
        resetTelemetryIdentity()
      } else {
        configureTelemetry(current.config, {
          replayReady: current.replayReady,
        })
        if (current.personId !== null && current.personId !== "") {
          identifyTelemetry(current.personId)
        }
      }
    }
    if (
      initial ||
      previous === null ||
      previous.destination !== current.destination ||
      previous.origin !== current.origin ||
      previous.personId !== current.personId ||
      previous.signedIn !== current.signedIn
    ) {
      void bindReplayConsentScope(
        current.origin,
        current.signedIn ? current.personId : null,
        current.signedIn ? current.destination : null
      )
    }
    if (
      initial ||
      previous === null ||
      previous.recording !== current.recording
    ) {
      setReplayRecording(current.recording)
    }
    last = current
  }

  return {
    mount: (props) => {
      if (mounted) {
        return
      }
      mounted = true
      uninstallExceptionHandlers = installExceptionHandlers()
      setBeforeServerAdopt(stopTelemetry)
      last = null
      apply(props, true)
    },
    unmount: () => {
      if (!mounted) {
        return
      }
      mounted = false
      setReplayRecording(false)
      uninstallExceptionHandlers?.()
      uninstallExceptionHandlers = null
      setBeforeServerAdopt(null)
      last = null
      destinationConfig = UNSET
      destination = null
    },
    update: (props) => {
      if (mounted) {
        apply(props, false)
      }
    },
  }
}
