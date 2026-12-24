import { todayISO } from "@chipin/core/date"
import { offsetDateISO } from "@chipin/core/expense-editor"
import { Ionicons } from "@expo/vector-icons"
import type { ReactNode } from "react"
import { useState } from "react"
import { Pressable, View } from "react-native"
import { Chip } from "@/components/chip"
import { AppText } from "@/components/text"
import { formatDayLabel, parseISODate } from "@/lib/date"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"
import { CalendarSheet } from "./calendar-sheet"

const absoluteDayLabel = (value: string): string => {
  const parsed = parseISODate(value)
  if (!parsed) {
    return formatDayLabel(value)
  }
  const withYear = parsed.getFullYear() !== new Date().getFullYear()
  return new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "short",
    ...(withYear ? { year: "numeric" as const } : null),
  }).format(parsed)
}

export function DateRow({
  date,
  onChange,
  originalDate,
  trailing,
}: {
  date: string
  onChange: (date: string) => void
  originalDate?: string
  trailing?: ReactNode
}) {
  const { colors } = useTheme()
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState(false)
  const today = todayISO()
  const yesterday = offsetDateISO(-1)
  const custom = date !== today && date !== yesterday
  const showPicked = picked && date !== ""
  const chipSelected = custom || showPicked
  const chipLabel = showPicked
    ? absoluteDayLabel(date)
    : custom
      ? formatDayLabel(date)
      : "Pick a date"

  return (
    <View style={{ gap: 8 }}>
      <View
        style={{
          alignItems: "center",
          flexDirection: "row",
          flexWrap: "wrap",
          gap: 6,
        }}
      >
        <Chip
          label="Today"
          onPress={() => {
            setPicked(false)
            onChange(today)
          }}
          selected={date === today && !showPicked}
        />
        <Chip
          label="Yesterday"
          onPress={() => {
            setPicked(false)
            onChange(yesterday)
          }}
          selected={date === yesterday && !showPicked}
        />
        <Pressable
          accessibilityLabel={chipLabel}
          accessibilityRole="button"
          accessibilityState={{ selected: chipSelected }}
          onPress={() => setOpen(true)}
          style={({ pressed }) => ({
            alignItems: "center",
            backgroundColor: chipSelected ? colors.accentSoft : colors.card,
            borderColor: chipSelected ? colors.accent : colors.border,
            borderRadius: radii.pill,
            borderWidth: 1,
            flexDirection: "row",
            gap: 4,
            minHeight: 44,
            opacity: pressed ? 0.6 : 1,
            paddingHorizontal: 10,
          })}
        >
          <Ionicons
            color={chipSelected ? colors.accent : colors.muted}
            name="calendar-outline"
            size={15}
          />
          <AppText tone={chipSelected ? "accent" : "muted"} variant="small">
            {chipLabel}
          </AppText>
        </Pressable>
        {trailing}
      </View>
      {originalDate ? (
        <View style={{ alignItems: "flex-start", gap: 4 }}>
          <AppText tone="muted" variant="small">
            Original expense date: {absoluteDayLabel(originalDate)}
          </AppText>
          <Chip
            label="Use original date"
            onPress={() => {
              setPicked(false)
              onChange(originalDate)
            }}
            selected={date === originalDate}
          />
        </View>
      ) : null}
      <CalendarSheet
        onChange={(next) => {
          setPicked(true)
          onChange(next)
        }}
        onClose={() => setOpen(false)}
        value={date}
        visible={open}
      />
    </View>
  )
}
