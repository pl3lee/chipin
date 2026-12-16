import type { Telemetry } from "@chipin/core/telemetry"
import { useSyncExternalStore } from "react"

import { Switch } from "~/components/ui/switch"
import { SettingsSection } from "~/features/settings/settings-section"
import {
  REPLAY_CONSENT_EVENT,
  readReplayConsent,
  replayConsentKey,
  writeReplayConsent,
} from "~/lib/replay-consent"

const destinationHost = (telemetry: Telemetry): string => {
  try {
    return new URL(telemetry.posthog_host).host
  } catch {
    return telemetry.posthog_host
  }
}

const sampleText = (rate: number): string =>
  rate >= 0.01
    ? `About ${Math.round(rate * 100)}% of sessions are sampled.`
    : "Under 1% of sessions are sampled."

const subscribe = (onStoreChange: () => void): (() => void) => {
  window.addEventListener(REPLAY_CONSENT_EVENT, onStoreChange)
  window.addEventListener("storage", onStoreChange)
  return () => {
    window.removeEventListener(REPLAY_CONSENT_EVENT, onStoreChange)
    window.removeEventListener("storage", onStoreChange)
  }
}

export function ReplayConsentSection({
  meId,
  telemetry,
}: {
  meId: string
  telemetry: Telemetry | null
}) {
  const key =
    telemetry === null || typeof window === "undefined"
      ? null
      : replayConsentKey(
          window.location.origin,
          telemetry.posthog_host,
          telemetry.posthog_token,
          meId
        )
  const consented = useSyncExternalStore(
    subscribe,
    () => {
      if (key === null) {
        return false
      }
      let storage: Storage | null = null
      try {
        storage = window.localStorage
      } catch {
        storage = null
      }
      return readReplayConsent(storage, key)
    },
    () => false
  )

  if (
    telemetry === null ||
    telemetry.provider !== "posthog" ||
    telemetry.replay_rate <= 0
  ) {
    return null
  }

  const toggle = (next: boolean): void => {
    if (key === null) {
      return
    }
    let storage: Storage | null = null
    try {
      storage = window.localStorage
    } catch {
      storage = null
    }
    writeReplayConsent(storage, key, next)
    window.dispatchEvent(new Event(REPLAY_CONSENT_EVENT))
  }

  return (
    <SettingsSection
      headingId="session-replays-heading"
      title="Session replays"
    >
      <div className="mt-4 flex items-start justify-between gap-4">
        <div>
          <p className="font-medium">Share masked session replays</p>
          <p className="mt-1 text-muted-foreground text-sm">
            Send a masked recording of this device on Home and Settings to{" "}
            {destinationHost(telemetry)} to help diagnose problems. Text, inputs
            and images are masked. {sampleText(telemetry.replay_rate)} You can
            turn this off any time and recording stops at once.
          </p>
        </div>
        <Switch
          aria-label="Share masked session replays"
          checked={consented}
          onCheckedChange={toggle}
        />
      </div>
    </SettingsSection>
  )
}
