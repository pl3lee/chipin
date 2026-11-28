import { Ionicons } from "@expo/vector-icons"
import { Pressable, View } from "react-native"

import { AppText } from "@/components/text"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

export function FiltersButton({
  count,
  onPress,
}: {
  count: number
  onPress: () => void
}) {
  const { colors } = useTheme()

  return (
    <Pressable
      accessible
      accessibilityLabel={count > 0 ? `Filters, ${count} active` : "Filters"}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({
        alignItems: "center",
        borderColor: colors.border,
        borderRadius: radii.control,
        borderWidth: 1,
        flexDirection: "row",
        gap: 6,
        justifyContent: "center",
        minHeight: 48,
        opacity: pressed ? 0.6 : 1,
        paddingHorizontal: 14,
      })}
    >
      <Ionicons color={colors.accent} name="options-outline" size={18} />
      <AppText tone="accent" variant="heading">
        Filters
      </AppText>
      {count > 0 ? (
        <View
          style={{
            alignItems: "center",
            backgroundColor: colors.accent,
            borderRadius: radii.pill,
            height: 20,
            justifyContent: "center",
            minWidth: 20,
            paddingHorizontal: 5,
          }}
        >
          <AppText tone="onAccent" variant="caption">
            {count}
          </AppText>
        </View>
      ) : null}
    </Pressable>
  )
}
