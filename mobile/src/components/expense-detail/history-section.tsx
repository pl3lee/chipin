import { Ionicons } from "@expo/vector-icons"
import { useState } from "react"
import { Pressable, View } from "react-native"

import { Avatar } from "@/components/avatar"
import { AppText } from "@/components/text"
import type { ActivityBody } from "@/generated/api/model"
import { expenseHistorySentence, formatDetailTime } from "@/lib/expense-detail"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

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
        style={({ pressed }) => ({
          alignItems: "center",
          alignSelf: "flex-start",
          flexDirection: "row",
          gap: 6,
          opacity: pressed ? 0.6 : 1,
        })}
      >
        <AppText tone="accent" variant="heading">
          {open ? "Hide history" : "Show history"}
        </AppText>
        <Ionicons
          color={colors.accent}
          name={open ? "chevron-up" : "chevron-down"}
          size={16}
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
                    {expenseHistorySentence(activity, meId)}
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
