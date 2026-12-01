import { Ionicons } from "@expo/vector-icons"
import { Pressable } from "react-native"

import { useTheme } from "@/theme/use-theme"

// FlowBack returns to the previous step, or leaves the flow when there is none.
export function FlowBack({ onPress }: { onPress: () => void }) {
  const { colors } = useTheme()

  return (
    <Pressable
      accessibilityLabel="Back"
      accessibilityRole="button"
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => ({
        alignItems: "center",
        alignSelf: "flex-start",
        height: 44,
        justifyContent: "center",
        marginLeft: -10,
        opacity: pressed ? 0.6 : 1,
        width: 44,
      })}
    >
      <Ionicons color={colors.ink} name="chevron-back" size={26} />
    </Pressable>
  )
}
