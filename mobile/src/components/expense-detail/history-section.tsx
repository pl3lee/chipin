import { describeActivity } from "@chipin/core/activity"
import type { ActivityBody } from "@chipin/core/generated/model"
import { Ionicons } from "@expo/vector-icons"
import { useState } from "react"
import { Pressable, View, type ViewStyle } from "react-native"
import { Avatar } from "@/components/avatar"
import { SkeletonBlock, SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { formatDetailTime } from "@/lib/expense-detail"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

const TOGGLE_ROW: ViewStyle = {
  alignItems: "center",
  alignSelf: "flex-start",
  flexDirection: "row",
  gap: 6,
  minHeight: 44,
}
const CHEVRON_SIZE = 16

export function HistorySection({
  activities,
  meId,
}: {
  activities: readonly ActivityBody[]
  meId: string
}) {
  const { colors } = useTheme()
  const [open, setOpen] = useState(false)

  if (activities.length === 0) {
    return null
  }

  return (
    <View style={{ gap: 14 }}>
      <Pressable
        accessible
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        hitSlop={8}
        onPress={() => setOpen((current) => !current)}
        style={({ pressed }) => [TOGGLE_ROW, { opacity: pressed ? 0.6 : 1 }]}
      >
        <AppText tone="muted" variant="small">
          {open ? "Hide history" : "Show history"}
        </AppText>
        <Ionicons
          color={colors.muted}
          name={open ? "chevron-up" : "chevron-down"}
          size={CHEVRON_SIZE}
        />
      </Pressable>

      {open ? (
        <View style={{ gap: 14 }}>
          {activities.map((activity) => (
            <View key={activity.id} style={{ flexDirection: "row", gap: 10 }}>
              <Avatar
                id={activity.actor?.id ?? "unknown"}
                isPlaceholder={activity.actor?.is_placeholder}
                name={activity.actor?.name ?? "?"}
                size={30}
              />
              <View style={{ flex: 1, gap: 3 }}>
                <View
                  style={{
                    alignItems: "center",
                    flexDirection: "row",
                    flexWrap: "wrap",
                    gap: 6,
                  }}
                >
                  <AppText style={{ flexShrink: 1 }} variant="small">
                    {describeActivity(activity, meId, "expenseHistory").map(
                      (segment) => (
                        <AppText
                          key={segment.id}
                          style={
                            segment.emphasis
                              ? { fontFamily: "Geist_500Medium" }
                              : null
                          }
                          variant="small"
                        >
                          {segment.text}
                        </AppText>
                      )
                    )}
                  </AppText>
                  {activity.via_agent ? (
                    <View
                      style={{
                        backgroundColor: colors.cardAlt,
                        borderRadius: radii.pill,
                        paddingHorizontal: 8,
                        paddingVertical: 2,
                      }}
                    >
                      <AppText tone="muted" variant="caption">
                        via agent
                      </AppText>
                    </View>
                  ) : null}
                </View>
                <AppText tone="muted" variant="caption">
                  {formatDetailTime(activity.created_at)}
                </AppText>
              </View>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  )
}

export function HistorySectionSkeleton() {
  return (
    <View style={TOGGLE_ROW}>
      <SkeletonText variant="small" width={110} />
      <SkeletonBlock
        height={CHEVRON_SIZE}
        radius={CHEVRON_SIZE / 2}
        width={CHEVRON_SIZE}
      />
    </View>
  )
}
