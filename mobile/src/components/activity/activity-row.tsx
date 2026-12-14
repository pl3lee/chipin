import {
  activityAmountLabel,
  activityTarget,
  describeActivity,
} from "@chipin/core/activity"
import type { ActivityBody } from "@chipin/core/generated/model"
import { formatMoney } from "@chipin/core/money"
import { Ionicons } from "@expo/vector-icons"
import type { ViewStyle } from "react-native"
import { Pressable, View } from "react-native"
import { Avatar } from "@/components/avatar"
import { Money } from "@/components/money"
import {
  SkeletonBlock,
  SkeletonCircle,
  SkeletonText,
} from "@/components/skeleton"
import { AppText } from "@/components/text"
import { formatTime } from "@/lib/date"
import { useTheme } from "@/theme/use-theme"

const ROW_FRAME: ViewStyle = {
  alignItems: "flex-start",
  flexDirection: "row",
  gap: 12,
  paddingHorizontal: 14,
  paddingVertical: 12,
}
const ACTOR_SIZE = 32
const ACTOR_ICON_SIZE = 16
const CHEVRON_SIZE = 16
const CHEVRON_MARGIN_TOP = 6
const TEXT_GAP = 3
const DOT_SLOT = 8

export function ActivityRow({
  activity,
  defaultCurrency,
  meId,
  onPress,
}: {
  activity: ActivityBody
  defaultCurrency: string
  meId: string
  onPress: (activity: ActivityBody) => void
}) {
  const { colors } = useTheme()
  const segments = describeActivity(activity, meId)
  const label = activityAmountLabel(activity, defaultCurrency)
  const signedMinor =
    label?.sign === "-" ? -label.amountMinor : (label?.amountMinor ?? 0)
  const target = activityTarget(activity, meId)
  const spoken = [
    activity.read ? null : "Unread.",
    segments.map((segment) => segment.text).join(""),
    label
      ? formatMoney(signedMinor, label.currency, {
          signDisplay: label.sign === null ? "never" : "always",
        }) + (label.word ? ` ${label.word}` : "")
      : null,
    activity.group_name ? activity.group_name : null,
    formatTime(activity.created_at),
    activity.via_agent ? "via agent" : null,
  ]
    .filter((part): part is string => part !== null)
    .join(" ")

  const content = (
    <View
      accessible={!target}
      accessibilityLabel={target ? undefined : spoken}
      style={[ROW_FRAME, { backgroundColor: colors.card }]}
    >
      <View
        style={{
          alignItems: "center",
          height: 20,
          justifyContent: "center",
          width: DOT_SLOT,
        }}
      >
        {!activity.read ? (
          <View
            style={{
              backgroundColor: colors.accent,
              borderRadius: DOT_SLOT / 2,
              height: DOT_SLOT,
              width: DOT_SLOT,
            }}
          />
        ) : null}
      </View>
      {activity.actor ? (
        <Avatar
          id={activity.actor.id}
          isPlaceholder={activity.actor.is_placeholder}
          name={activity.actor.name}
          size={ACTOR_SIZE}
        />
      ) : (
        <View
          style={{
            alignItems: "center",
            backgroundColor: colors.cardAlt,
            borderRadius: ACTOR_SIZE / 2,
            height: ACTOR_SIZE,
            justifyContent: "center",
            width: ACTOR_SIZE,
          }}
        >
          <Ionicons
            color={colors.muted}
            name="pulse-outline"
            size={ACTOR_ICON_SIZE}
          />
        </View>
      )}
      <View style={{ flex: 1, gap: TEXT_GAP }}>
        <AppText variant="small">
          {segments.map((segment) => (
            <AppText
              key={segment.id}
              style={
                segment.emphasis ? { fontFamily: "Geist_500Medium" } : null
              }
              variant="small"
            >
              {segment.text}
            </AppText>
          ))}
        </AppText>
        <AppText tone="muted" variant="caption">
          {activity.group_name ? `${activity.group_name} · ` : ""}
          {formatTime(activity.created_at)}
          {activity.via_agent ? " · via agent" : ""}
        </AppText>
      </View>
      {label ? (
        <View style={{ alignItems: "flex-end", gap: TEXT_GAP }}>
          <Money
            amountMinor={signedMinor}
            currency={label.currency}
            signDisplay={label.sign === null ? "never" : "always"}
            tone={label.tone}
            variant="small"
          />
          {label.word ? (
            <AppText tone={label.tone} variant="caption">
              {label.word}
            </AppText>
          ) : null}
        </View>
      ) : null}
      {target ? (
        <Ionicons
          color={colors.muted}
          name="chevron-forward"
          size={CHEVRON_SIZE}
          style={{ marginTop: CHEVRON_MARGIN_TOP }}
        />
      ) : null}
    </View>
  )

  if (!target) {
    return content
  }

  return (
    <Pressable
      accessibilityHint="Opens what this activity is about"
      accessibilityLabel={spoken}
      accessibilityRole="button"
      onPress={() => onPress(activity)}
      style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
    >
      {content}
    </Pressable>
  )
}

export function ActivityRowSkeleton() {
  const { colors } = useTheme()

  return (
    <View style={[ROW_FRAME, { backgroundColor: colors.card }]}>
      <SkeletonCircle size={ACTOR_SIZE} />
      <View style={{ flex: 1, gap: TEXT_GAP }}>
        <SkeletonText variant="small" width="85%" />
        <SkeletonText variant="caption" width="30%" />
      </View>
      <View style={{ marginTop: CHEVRON_MARGIN_TOP }}>
        <SkeletonBlock height={CHEVRON_SIZE} radius={8} width={CHEVRON_SIZE} />
      </View>
    </View>
  )
}
