import { Ionicons } from "@expo/vector-icons"
import { Pressable, View } from "react-native"

import { Avatar } from "@/components/avatar"
import { Money } from "@/components/money"
import { AppText } from "@/components/text"
import type { ActivityBody } from "@/generated/api/model"
import { activityEffect, describeActivity } from "@/lib/activity"
import { activityTarget } from "@/lib/activity-feed"
import { formatTime } from "@/lib/date"
import { formatMoney } from "@/lib/money"
import { useTheme } from "@/theme/use-theme"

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
  const effect = activityEffect(activity, defaultCurrency)
  const target = activityTarget(activity, meId)
  const spoken = [
    activity.read ? null : "Unread.",
    segments.map((segment) => segment.text).join(""),
    effect
      ? `${effect.label} ${formatMoney(effect.amountMinor, effect.currency)}`
      : null,
    formatTime(activity.created_at),
    activity.via_agent ? "via agent" : null,
  ]
    .filter((part): part is string => part !== null)
    .join(" ")

  const content = (
    <View
      accessible={!target}
      accessibilityLabel={target ? undefined : spoken}
      style={{
        alignItems: "flex-start",
        backgroundColor: colors.card,
        flexDirection: "row",
        gap: 12,
        paddingHorizontal: 14,
        paddingVertical: 12,
      }}
    >
      {activity.actor ? (
        <Avatar
          id={activity.actor.id}
          isPlaceholder={activity.actor.is_placeholder}
          name={activity.actor.name}
          size={32}
        />
      ) : (
        <View
          style={{
            alignItems: "center",
            backgroundColor: colors.cardAlt,
            borderRadius: 16,
            height: 32,
            justifyContent: "center",
            width: 32,
          }}
        >
          <Ionicons color={colors.muted} name="pulse-outline" size={16} />
        </View>
      )}
      <View style={{ flex: 1, gap: 3 }}>
        <AppText variant="small">
          {!activity.read ? (
            <AppText style={{ color: colors.accent }} variant="small">
              {"• "}
            </AppText>
          ) : null}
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
          {effect ? (
            <AppText tone="muted" variant="small">
              {" · "}
              {effect.label}{" "}
              <Money
                amountMinor={effect.amountMinor}
                currency={effect.currency}
                tone={effect.tone}
                variant="small"
              />
            </AppText>
          ) : null}
        </AppText>
        <AppText tone="muted" variant="caption">
          {formatTime(activity.created_at)}
          {activity.via_agent ? " · via agent" : ""}
        </AppText>
      </View>
      {target ? (
        <Ionicons
          color={colors.muted}
          name="chevron-forward"
          size={16}
          style={{ marginTop: 6 }}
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
