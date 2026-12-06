import { useRouter } from "expo-router"
import type { ViewStyle } from "react-native"
import { Pressable, View } from "react-native"

import { CategoryIcon } from "@/components/category-icon"
import { Divider } from "@/components/divider"
import { Money } from "@/components/money"
import { SkeletonBlock, SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"
import type { ScheduleBody } from "@/generated/api/model"
import { scheduleCadence, scheduleTitle } from "@/lib/settings-recurring"
import { useStackedRows } from "@/theme/layout"
import type { ThemeColors } from "@/theme/tokens"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

const ICON_SIZE = 34
const TEXT_GAP = 3

const listCard = (colors: ThemeColors): ViewStyle => ({
  backgroundColor: colors.card,
  borderColor: colors.border,
  borderRadius: radii.card,
  borderWidth: 1,
  overflow: "hidden",
})

const ROW: ViewStyle = { alignItems: "center", flexDirection: "row", gap: 8 }

const itemFrame = (stacked: boolean): ViewStyle => ({
  alignItems: stacked ? "flex-start" : "center",
  flex: 1,
  flexDirection: "row",
  gap: 12,
  paddingHorizontal: 14,
  paddingVertical: 12,
})

const titleFrame = (stacked: boolean): ViewStyle => ({
  alignItems: stacked ? "flex-start" : "baseline",
  flexDirection: stacked ? "column" : "row",
  gap: stacked ? 2 : 8,
})

const STOP_FRAME: ViewStyle = {
  justifyContent: "center",
  minHeight: 44,
  paddingRight: 14,
}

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
    <View style={listCard(colors)}>
      {schedules.map((schedule, index) => (
        <View key={schedule.id}>
          {index > 0 ? <Divider /> : null}
          <View style={ROW}>
            <Pressable
              accessibilityHint="Opens the expense to edit it"
              accessibilityRole="button"
              onPress={() => onOpen(schedule.template.id)}
              style={({ pressed }) => ({
                ...itemFrame(stacked),
                opacity: pressed ? 0.6 : 1,
              })}
            >
              <CategoryIcon
                category={schedule.template.category}
                size={ICON_SIZE}
              />
              <View style={{ flex: 1, gap: TEXT_GAP }}>
                <View style={titleFrame(stacked)}>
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
                ...STOP_FRAME,
                opacity: pressed || stopping ? 0.6 : 1,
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

export function RecurringListSkeleton({ rows = 2 }: { rows?: number }) {
  const { colors } = useTheme()
  const stacked = useStackedRows()

  return (
    <View style={listCard(colors)}>
      {[0, 1].slice(0, rows).map((line) => (
        <View key={`recurring-skeleton-${line}`}>
          {line > 0 ? <Divider /> : null}
          <View style={ROW}>
            <View style={itemFrame(stacked)}>
              <SkeletonBlock
                height={ICON_SIZE}
                radius={radii.control}
                width={ICON_SIZE}
              />
              <View style={{ flex: 1, gap: TEXT_GAP }}>
                <View style={titleFrame(stacked)}>
                  <View style={{ flex: 1 }}>
                    <SkeletonText variant="heading" width="60%" />
                  </View>
                  <SkeletonText variant="money" width={58} />
                </View>
                <SkeletonText variant="caption" width="75%" />
              </View>
            </View>
            <View style={STOP_FRAME}>
              <SkeletonText variant="small" width={32} />
            </View>
          </View>
        </View>
      ))}
    </View>
  )
}
