import { Ionicons } from "@expo/vector-icons"
import { Pressable, View } from "react-native"
import { useTheme } from "@/theme/use-theme"

import { AppText } from "./text"

export function TextLink({
  children,
  disabled,
  disclosure,
  expanded,
  onPress,
  tone = "muted",
}: {
  children: string
  disabled?: boolean
  disclosure?: boolean
  expanded?: boolean
  onPress: () => void
  tone?: "accent" | "muted"
}) {
  const { colors } = useTheme()
  return (
    <Pressable
      accessibilityLabel={children}
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled === true, expanded }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        alignSelf: "flex-start",
        justifyContent: "center",
        minHeight: 44,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <View style={{ alignItems: "center", flexDirection: "row", gap: 6 }}>
        <AppText tone={tone} variant="small">
          {children}
        </AppText>
        {disclosure && expanded !== undefined ? (
          <Ionicons
            accessible={false}
            importantForAccessibility="no"
            aria-hidden
            color={colors[tone]}
            name={expanded ? "chevron-up" : "chevron-down"}
            size={16}
          />
        ) : null}
      </View>
    </Pressable>
  )
}
