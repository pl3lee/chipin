import { todayISO } from "@chipin/core/date"
import { offsetDateISO } from "@chipin/core/expense-editor"
import { Ionicons } from "@expo/vector-icons"
import type { ReactNode } from "react"
import { useState } from "react"
import { Pressable, View } from "react-native"
import { Chip } from "@/components/chip"
import { AppText } from "@/components/text"
import { formatDayLabel } from "@/lib/date"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"
import { CalendarSheet } from "./calendar-sheet"

export function DateRow({
  date,
  onChange,
  trailing,
}: {
  date: string
  onChange: (date: string) => void
  trailing?: ReactNode
}) {
  const { colors } = useTheme()
  const [open, setOpen] = useState(false)
  const today = todayISO()
  const yesterday = offsetDateISO(-1)
  const custom = date !== today && date !== yesterday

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
          onPress={() => onChange(today)}
          selected={date === today}
        />
        <Chip
          label="Yesterday"
          onPress={() => onChange(yesterday)}
          selected={date === yesterday}
        />
        <Pressable
          accessibilityLabel="Pick a date"
          accessibilityRole="button"
          accessibilityState={{ selected: custom }}
          onPress={() => setOpen(true)}
          style={({ pressed }) => ({
            alignItems: "center",
            backgroundColor: custom ? colors.accentSoft : colors.card,
            borderColor: custom ? colors.accent : colors.border,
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
            color={custom ? colors.accent : colors.muted}
            name="calendar-outline"
            size={15}
          />
          <AppText tone={custom ? "accent" : "muted"} variant="small">
            {custom ? formatDayLabel(date) : "Pick a date"}
          </AppText>
        </Pressable>
        {trailing}
      </View>
      <CalendarSheet
        onChange={onChange}
        onClose={() => setOpen(false)}
        value={date}
        visible={open}
      />
    </View>
  )
}
