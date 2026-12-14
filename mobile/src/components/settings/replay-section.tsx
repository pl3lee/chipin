import { Switch, View } from "react-native"

import { AppText } from "@/components/text"
import { useSession } from "@/session/use-session"
import { setReplayConsent, useReplayConsent } from "@/telemetry/consent"
import {
  formatSampleRate,
  isVerifiedNativeReplayBuild,
} from "@/telemetry/replay"
import { useTheme } from "@/theme/use-theme"

import { SettingsGroup } from "./rows"

const hostOf = (value: string): string => {
  try {
    return new URL(value).hostname
  } catch {
    return "the telemetry host"
  }
}

// ReplaySection is the per-account, per-server device consent for masked
// session replays. It appears only when the connected server advertises a
// replay sample, and explains the destination, the sample and revocation.
export function ReplaySection({ personId }: { personId: string | null }) {
  const session = useSession()
  const consent = useReplayConsent()
  const { colors } = useTheme()
  const config = session.telemetry

  if (
    !isVerifiedNativeReplayBuild() ||
    config === null ||
    config.provider !== "posthog" ||
    config.replay_rate <= 0 ||
    personId === null ||
    personId === ""
  ) {
    return null
  }

  const scoped =
    consent !== null &&
    consent.origin === session.origin &&
    consent.personId === personId &&
    consent.host === config.posthog_host &&
    consent.token === config.posthog_token
  const value = scoped ? consent.consented : false
  const host = hostOf(config.posthog_host)
  const sample = formatSampleRate(config.replay_rate)
  const detail =
    "Sends masked recordings of your home and Settings screens to " +
    host +
    " so the server operator can see layout problems. Text, inputs and images are masked. About " +
    sample +
    " of sessions are recorded. Turn this off any time to stop sharing."

  return (
    <SettingsGroup title="Session replays">
      <View
        style={{
          alignItems: "center",
          backgroundColor: colors.card,
          flexDirection: "row",
          gap: 12,
          minHeight: 56,
          paddingHorizontal: 14,
          paddingVertical: 12,
        }}
      >
        <View style={{ flex: 1, gap: 2 }}>
          <AppText variant="body">Share masked session replays</AppText>
          <AppText tone="muted" variant="caption">
            {detail}
          </AppText>
        </View>
        <Switch
          accessibilityLabel="Share masked session replays"
          ios_backgroundColor={colors.cardAlt}
          onValueChange={(next) => {
            void setReplayConsent(next)
          }}
          testID="replay-consent-switch"
          thumbColor={value ? colors.accent : colors.card}
          trackColor={{ false: colors.cardAlt, true: colors.accentSoft }}
          value={value}
        />
      </View>
    </SettingsGroup>
  )
}
