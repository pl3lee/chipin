import { expenseSearchClearFiltersLabel } from "@chipin/core/expense-search"
import { Ionicons } from "@expo/vector-icons"
import { Pressable, View } from "react-native"

import { AppText } from "@/components/text"
import type { ExpenseFilterChip, ExpenseFilterKey } from "@/lib/expense-search"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

export function ExpenseFilterChips({
  chips,
  onClear,
  onRemove,
}: {
  chips: readonly ExpenseFilterChip[]
  onClear: () => void
  onRemove: (key: ExpenseFilterKey) => void
}) {
  const { colors } = useTheme()

  if (chips.length === 0) {
    return null
  }

  return (
    <View
      style={{
        alignItems: "center",
        flexDirection: "row",
        flexWrap: "wrap",
        gap: 8,
      }}
    >
      {chips.map((chip) => (
        <View
          key={chip.key}
          style={{
            alignItems: "center",
            backgroundColor: colors.cardAlt,
            borderRadius: radii.pill,
            flexDirection: "row",
            gap: 2,
            minHeight: 32,
            paddingLeft: 12,
            paddingRight: 2,
          }}
        >
          <AppText variant="small">{chip.label}</AppText>
          <Pressable
            accessible
            accessibilityLabel={`Remove ${chip.label} filter`}
            accessibilityRole="button"
            hitSlop={8}
            onPress={() => onRemove(chip.key)}
            style={({ pressed }) => ({
              alignItems: "center",
              height: 30,
              justifyContent: "center",
              opacity: pressed ? 0.6 : 1,
              width: 30,
            })}
          >
            <Ionicons color={colors.muted} name="close" size={16} />
          </Pressable>
        </View>
      ))}
      <Pressable
        accessible
        accessibilityLabel={expenseSearchClearFiltersLabel}
        accessibilityRole="button"
        hitSlop={8}
        onPress={onClear}
        style={({ pressed }) => ({
          opacity: pressed ? 0.6 : 1,
          paddingHorizontal: 4,
          paddingVertical: 6,
        })}
      >
        <AppText tone="accent" variant="small">
          {expenseSearchClearFiltersLabel}
        </AppText>
      </Pressable>
    </View>
  )
}
