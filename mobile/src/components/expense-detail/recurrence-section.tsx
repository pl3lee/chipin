import type { Expense } from "@chipin/core/generated/model"
import { Ionicons } from "@expo/vector-icons"
import { Pressable, View } from "react-native"
import { AppText } from "@/components/text"
import { formatDetailDate, repeatLabel } from "@/lib/expense-detail"
import { useTheme } from "@/theme/use-theme"

export function RecurrenceSection({
  expense,
  nextDate,
  onStop,
  stopping,
}: {
  expense: Expense
  nextDate: string | null
  onStop: () => void
  stopping: boolean
}) {
  const { colors } = useTheme()
  const schedule = nextDate ? `, next on ${formatDetailDate(nextDate)}` : ""

  return (
    <View style={{ alignItems: "center", flexDirection: "row", gap: 10 }}>
      <Ionicons color={colors.muted} name="repeat-outline" size={20} />
      <AppText style={{ flex: 1 }} variant="small">
        {`Repeats ${repeatLabel(expense.repeat)}${schedule}`}
      </AppText>
      {expense.recurring_schedule_id ? (
        <Pressable
          accessible
          accessibilityLabel="Stop repeating"
          accessibilityRole="button"
          accessibilityState={{ disabled: stopping }}
          disabled={stopping}
          hitSlop={8}
          onPress={onStop}
          style={({ pressed }) => ({ opacity: pressed || stopping ? 0.6 : 1 })}
        >
          <AppText tone="accent" variant="small">
            Stop
          </AppText>
        </Pressable>
      ) : null}
    </View>
  )
}
