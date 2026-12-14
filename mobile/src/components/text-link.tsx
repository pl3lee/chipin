import { Pressable } from "react-native"

import { AppText } from "./text"

export function TextLink({
  children,
  disabled,
  expanded,
  onPress,
  tone = "muted",
}: {
  children: string
  disabled?: boolean
  expanded?: boolean
  onPress: () => void
  tone?: "accent" | "muted"
}) {
  return (
    <Pressable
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
      <AppText tone={tone} variant="small">
        {children}
      </AppText>
    </Pressable>
  )
}
