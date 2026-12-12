import { todayISO } from "@chipin/core/date"
import { offsetDateISO } from "@chipin/core/expense-editor"
import { Ionicons } from "@expo/vector-icons"
import type { DateTimePickerEvent } from "@react-native-community/datetimepicker"
import DateTimePicker from "@react-native-community/datetimepicker"
import { useState } from "react"
import { Platform, Pressable, View } from "react-native"
import { Chip } from "@/components/chip"
import { AppText } from "@/components/text"
import { formatDayLabel, parseISODate } from "@/lib/date"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

export function DateRow({
  date,
  onChange,
}: {
  date: string
  onChange: (date: string) => void
}) {
  const { colors } = useTheme()
  const [open, setOpen] = useState(false)
  const today = todayISO()
  const yesterday = offsetDateISO(-1)
  const custom = date !== today && date !== yesterday

  const onPick = (event: DateTimePickerEvent, selected?: Date) => {
    if (Platform.OS === "android") {
      setOpen(false)
    }
    if (event.type === "set" && selected) {
      const year = selected.getFullYear()
      const month = String(selected.getMonth() + 1).padStart(2, "0")
      const day = String(selected.getDate()).padStart(2, "0")
      onChange(`${year}-${month}-${day}`)
    }
  }

  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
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
          onPress={() => setOpen((current) => !current)}
          style={({ pressed }) => ({
            alignItems: "center",
            backgroundColor: custom ? colors.accentSoft : colors.card,
            borderColor: custom ? colors.accent : colors.border,
            borderRadius: radii.pill,
            borderWidth: 1,
            flexDirection: "row",
            gap: 6,
            minHeight: 44,
            opacity: pressed ? 0.6 : 1,
            paddingHorizontal: 12,
          })}
        >
          <Ionicons
            color={custom ? colors.accent : colors.muted}
            name="calendar-outline"
            size={16}
          />
          <AppText tone={custom ? "accent" : "muted"} variant="small">
            {custom ? formatDayLabel(date) : "Pick a date"}
          </AppText>
        </Pressable>
      </View>
      {open ? (
        <DateTimePicker
          display={Platform.OS === "ios" ? "inline" : "default"}
          mode="date"
          onChange={onPick}
          value={parseISODate(date) ?? new Date()}
        />
      ) : null}
    </View>
  )
}
