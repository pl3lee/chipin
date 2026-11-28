import { Ionicons } from "@expo/vector-icons"
import type { ComponentProps } from "react"
import { Pressable } from "react-native"

import { useTheme } from "@/theme/use-theme"

export function HeaderAction({
  accessibilityLabel,
  name,
  onPress,
}: {
  accessibilityLabel: string
  name: ComponentProps<typeof Ionicons>["name"]
  onPress: () => void
}) {
  const { colors } = useTheme()

  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => ({
        alignItems: "center",
        height: 44,
        justifyContent: "center",
        opacity: pressed ? 0.6 : 1,
        width: 44,
      })}
    >
      <Ionicons color={colors.ink} name={name} size={24} />
    </Pressable>
  )
}
