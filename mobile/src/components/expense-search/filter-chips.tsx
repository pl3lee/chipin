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
            minHeight: 44,
            paddingLeft: 14,
            paddingRight: 0,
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
              height: 44,
              justifyContent: "center",
              opacity: pressed ? 0.6 : 1,
              width: 44,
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
          justifyContent: "center",
          minHeight: 44,
          opacity: pressed ? 0.6 : 1,
          paddingHorizontal: 8,
        })}
      >
        <AppText tone="accent" variant="small">
          {expenseSearchClearFiltersLabel}
        </AppText>
      </Pressable>
    </View>
  )
}
