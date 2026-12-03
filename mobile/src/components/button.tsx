import type { StyleProp, ViewStyle } from "react-native"
import { ActivityIndicator, Pressable } from "react-native"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

import { AppText } from "./text"

export type ButtonVariant = "ghost" | "primary" | "secondary" | "destructive"

export function Button({
  accessibilityLabel,
  disabled = false,
  label,
  loading = false,
  onPress,
  style,
  variant = "primary",
}: {
  accessibilityLabel?: string
  disabled?: boolean
  label: string
  loading?: boolean
  onPress: () => void
  style?: StyleProp<ViewStyle>
  variant?: ButtonVariant
}) {
  const { colors } = useTheme()
  const inactive = disabled || loading

  const background =
    variant === "primary"
      ? colors.accent
      : variant === "destructive"
        ? colors.oweSoft
        : variant === "secondary"
          ? "transparent"
          : "transparent"
  const border = variant === "secondary" ? colors.border : "transparent"
  const textTone =
    variant === "primary"
      ? "onAccent"
      : variant === "destructive"
        ? "owe"
        : "accent"

  return (
    <Pressable
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityRole="button"
      accessibilityState={{ disabled: inactive }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [
        {
          alignItems: "center",
          backgroundColor: background,
          borderColor: border,
          borderRadius: radii.control,
          borderWidth: variant === "secondary" ? 1 : 0,
          justifyContent: "center",
          minHeight: 48,
          opacity: pressed || inactive ? 0.65 : 1,
          paddingHorizontal: 18,
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator
          color={variant === "primary" ? colors.onAccent : colors.accent}
        />
      ) : (
        <AppText
          style={{ textAlign: "center" }}
          tone={textTone}
          variant="heading"
        >
          {label}
        </AppText>
      )}
    </Pressable>
  )
}
