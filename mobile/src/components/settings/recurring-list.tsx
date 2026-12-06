import { useRouter } from "expo-router"
import { Pressable, View } from "react-native"

import { CategoryIcon } from "@/components/category-icon"
import { Divider } from "@/components/divider"
import { Money } from "@/components/money"
import { AppText } from "@/components/text"
import type { ScheduleBody } from "@/generated/api/model"
import { scheduleCadence, scheduleTitle } from "@/lib/settings-recurring"
import { useStackedRows } from "@/theme/layout"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

export function RecurringList({
  onOpen,
  onStop,
  schedules,
  stopping,
}: {
  onOpen: (expenseId: string) => void
  onStop: (schedule: ScheduleBody) => void
  schedules: readonly ScheduleBody[]
  stopping: boolean
}) {
  const { colors } = useTheme()
  const router = useRouter()
  const stacked = useStackedRows()

  return (
    <View
      style={{
        backgroundColor: colors.card,
        borderColor: colors.border,
        borderRadius: radii.card,
        borderWidth: 1,
        overflow: "hidden",
      }}
    >
      {schedules.map((schedule, index) => (
        <View key={schedule.id}>
          {index > 0 ? <Divider /> : null}
          <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
            <Pressable
              accessibilityHint="Opens the expense to edit it"
              accessibilityRole="button"
              onPress={() => onOpen(schedule.template.id)}
              style={({ pressed }) => ({
                alignItems: stacked ? "flex-start" : "center",
                flex: 1,
                flexDirection: "row",
                gap: 12,
                opacity: pressed ? 0.6 : 1,
                paddingHorizontal: 14,
                paddingVertical: 12,
              })}
            >
              <CategoryIcon category={schedule.template.category} />
              <View style={{ flex: 1, gap: 3 }}>
                <View
                  style={{
                    alignItems: stacked ? "flex-start" : "baseline",
                    flexDirection: stacked ? "column" : "row",
                    gap: stacked ? 2 : 8,
                  }}
                >
                  <AppText
                    numberOfLines={1}
                    style={stacked ? undefined : { flex: 1 }}
                    variant="heading"
                  >
                    {scheduleTitle(schedule.template.description)}
                  </AppText>
                  <Money
                    amountMinor={schedule.template.total_minor}
                    currency={schedule.template.currency}
                    tone="ink"
                    variant="money"
                  />
                </View>
                <AppText tone="muted" variant="caption">
                  {`${scheduleCadence(schedule.frequency, schedule.next_date)} · ${
                    schedule.template.group_name.trim() || "Direct"
                  }`}
                </AppText>
              </View>
            </Pressable>
            <Pressable
              accessibilityLabel={`Stop repeating ${scheduleTitle(
                schedule.template.description
              )}`}
              accessibilityRole="button"
              accessibilityState={{ disabled: stopping }}
              disabled={stopping}
              hitSlop={8}
              onPress={() => onStop(schedule)}
              style={({ pressed }) => ({
                justifyContent: "center",
                minHeight: 44,
                opacity: pressed || stopping ? 0.6 : 1,
                paddingRight: 14,
              })}
            >
              <AppText tone="accent" variant="small">
                Stop
              </AppText>
            </Pressable>
          </View>
        </View>
      ))}
      {schedules.length === 0 ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push("/expense/new")}
          style={({ pressed }) => ({
            gap: 4,
            opacity: pressed ? 0.6 : 1,
            padding: 16,
          })}
        >
          <AppText variant="heading">Nothing repeats yet</AppText>
          <AppText tone="muted" variant="small">
            Choose a repeat when you add or edit an expense and it will show up
            here.
          </AppText>
          <AppText tone="accent" variant="small">
            Add an expense
          </AppText>
        </Pressable>
      ) : null}
    </View>
  )
}
