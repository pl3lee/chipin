import type { ScheduleBody } from "@chipin/core/generated/model"
import { Ionicons } from "@expo/vector-icons"
import { useRouter } from "expo-router"
import type { ViewStyle } from "react-native"
import { Pressable, View } from "react-native"
import { CategoryIcon } from "@/components/category-icon"
import { Money } from "@/components/money"
import { SkeletonBlock, SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { scheduleCadence, scheduleTitle } from "@/lib/settings-recurring"
import { useStackedRows } from "@/theme/layout"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

import { SettingsGroup, SettingsGroupSkeleton } from "./rows"

const ICON_SIZE = 34
const TEXT_GAP = 3
const SKELETON_ROWS = 2

const ROW: ViewStyle = { alignItems: "center", flexDirection: "row", gap: 8 }

const itemFrame = (stacked: boolean): ViewStyle => ({
  alignItems: stacked ? "flex-start" : "center",
  flex: 1,
  flexDirection: "row",
  gap: 12,
  paddingVertical: 12,
})

const titleFrame = (stacked: boolean): ViewStyle => ({
  alignItems: stacked ? "flex-start" : "baseline",
  flexDirection: stacked ? "column" : "row",
  gap: stacked ? 2 : 8,
})

const STOP_FRAME: ViewStyle = {
  alignItems: "center",
  borderRadius: radii.control,
  borderWidth: 1,
  flexDirection: "row",
  gap: 4,
  justifyContent: "center",
  marginRight: 12,
  minHeight: 44,
  minWidth: 44,
  paddingHorizontal: 10,
}

const capitalize = (value: string): string =>
  value.charAt(0).toUpperCase() + value.slice(1)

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
  const router = useRouter()
  const stacked = useStackedRows()
  const { colors } = useTheme()

  return (
    <SettingsGroup>
      {schedules.map((schedule) => (
        <View key={schedule.id} style={ROW}>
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
                {`${capitalize(
                  scheduleCadence(schedule.frequency, schedule.next_date)
                )} · ${schedule.template.group_name.trim() || "Direct"}`}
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
              borderColor: colors.border,
              opacity: pressed || stopping ? 0.6 : 1,
            })}
          >
            <Ionicons
              color={colors.accent}
              name="stop-circle-outline"
              size={16}
            />
            <AppText tone="accent" variant="small">
              Stop
            </AppText>
          </Pressable>
        </View>
      ))}
      {schedules.length === 0 ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push("/expense/new")}
          style={({ pressed }) => ({
            gap: 4,
            opacity: pressed ? 0.6 : 1,
            paddingHorizontal: 0,
            paddingVertical: 12,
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
    </SettingsGroup>
  )
}

export function RecurringListSkeleton() {
  const stacked = useStackedRows()

  return (
    <SettingsGroupSkeleton>
      {Array.from({ length: SKELETON_ROWS }, (_, line) => line).map((line) => (
        <View key={`recurring-skeleton-${line}`} style={ROW}>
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
          <View style={[STOP_FRAME, { borderColor: "transparent" }]}>
            <SkeletonText variant="small" width={32} />
          </View>
        </View>
      ))}
    </SettingsGroupSkeleton>
  )
}
