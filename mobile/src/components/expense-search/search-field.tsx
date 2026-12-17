import {
  expenseSearchPeopleFilterLabel,
  expenseSearchPeopleHint,
  expenseSearchPlaceholder,
  expenseSearchShortPlaceholder,
} from "@chipin/core/expense-search"
import { Ionicons } from "@expo/vector-icons"
import { Pressable, TextInput, View } from "react-native"

import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

export function ExpenseSearchField({
  onChangeText,
  value,
}: {
  onChangeText: (value: string) => void
  value: string
}) {
  const { colors } = useTheme()

  return (
    <View
      style={{
        alignItems: "center",
        backgroundColor: colors.card,
        borderColor: colors.fieldBorder,
        borderRadius: radii.control,
        borderWidth: 1,
        flex: 1,
        flexDirection: "row",
        gap: 8,
        minHeight: 48,
        paddingLeft: 12,
        paddingRight: value === "" ? 12 : 0,
      }}
    >
      <Ionicons color={colors.muted} name="search" size={18} />
      <TextInput
        accessibilityHint={`${expenseSearchPlaceholder}. ${expenseSearchPeopleHint} ${expenseSearchPeopleFilterLabel}.`}
        accessibilityLabel="Search expenses"
        autoCapitalize="none"
        autoCorrect={false}
        onChangeText={onChangeText}
        placeholder={expenseSearchShortPlaceholder}
        placeholderTextColor={colors.muted}
        returnKeyType="search"
        selectionColor={colors.accent}
        style={{
          color: colors.ink,
          flex: 1,
          fontFamily: "Geist_400Regular",
          fontSize: 16,
          minHeight: 46,
          paddingVertical: 10,
        }}
        value={value}
      />
      {value !== "" ? (
        <Pressable
          accessibilityLabel="Clear search"
          accessibilityRole="button"
          onPress={() => onChangeText("")}
          style={({ pressed }) => ({
            alignItems: "center",
            height: 44,
            justifyContent: "center",
            marginLeft: -8,
            opacity: pressed ? 0.6 : 1,
            width: 44,
          })}
        >
          <Ionicons color={colors.muted} name="close-circle" size={18} />
        </Pressable>
      ) : null}
    </View>
  )
}
