import type { DimensionValue, StyleProp, ViewStyle } from "react-native"
import { ActivityIndicator, Pressable } from "react-native"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

import { SkeletonBlock } from "./skeleton"
import { AppText } from "./text"

export const BUTTON_HEIGHT = 48

export type ButtonVariant = "ghost" | "primary" | "secondary" | "destructive"

export function Button({
  accessibilityHint,
  accessibilityLabel,
  disabled = false,
  label,
  loading = false,
  onPress,
  style,
  variant = "primary",
}: {
  accessibilityHint?: string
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

  // The label takes one line: a button that wraps grows past the footer it sits
  // in, so a long label shortens with an ellipsis instead.
  return (
    <Pressable
      accessibilityHint={accessibilityHint}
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
          minHeight: BUTTON_HEIGHT,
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
          numberOfLines={1}
          style={{ flexShrink: 1, textAlign: "center" }}
          tone={textTone}
          variant="heading"
        >
          {label}
        </AppText>
      )}
    </Pressable>
  )
}

export function ButtonSkeleton({ width }: { width?: DimensionValue }) {
  return (
    <SkeletonBlock
      height={BUTTON_HEIGHT}
      radius={radii.control}
      width={width}
    />
  )
}
