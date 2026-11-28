import { Ionicons } from "@expo/vector-icons"
import type { ReactNode } from "react"
import { Pressable, View } from "react-native"

import { AppText } from "@/components/text"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

export function SettingsGroup({
  children,
  title,
}: {
  children: ReactNode
  title?: string
}) {
  const { colors } = useTheme()

  return (
    <View style={{ gap: 8 }}>
      {title ? (
        <AppText tone="muted" variant="small">
          {title}
        </AppText>
      ) : null}
      <View
        style={{
          backgroundColor: colors.border,
          borderColor: colors.border,
          borderRadius: radii.card,
          borderWidth: 1,
          gap: 1,
          overflow: "hidden",
        }}
      >
        {children}
      </View>
    </View>
  )
}

export function SettingsBlock({
  children,
  gap = 16,
}: {
  children: ReactNode
  gap?: number
}) {
  const { colors } = useTheme()

  return (
    <View style={{ backgroundColor: colors.card, gap, padding: 16 }}>
      {children}
    </View>
  )
}

export function SettingsRow({
  accessibilityHint,
  detail,
  label,
  leading,
  onPress,
  right,
}: {
  accessibilityHint?: string
  detail?: string
  label: string
  leading?: ReactNode
  onPress?: () => void
  right?: ReactNode
}) {
  const { colors } = useTheme()
  const content = (
    <View
      style={{
        alignItems: "center",
        backgroundColor: colors.card,
        flexDirection: "row",
        gap: 12,
        minHeight: 56,
        paddingHorizontal: 14,
        paddingVertical: 12,
      }}
    >
      {leading}
      <View style={{ flex: 1, gap: 2 }}>
        <AppText variant="body">{label}</AppText>
        {detail ? (
          <AppText numberOfLines={2} tone="muted" variant="caption">
            {detail}
          </AppText>
        ) : null}
      </View>
      {right ??
        (onPress ? (
          <Ionicons color={colors.muted} name="chevron-forward" size={18} />
        ) : null)}
    </View>
  )

  if (!onPress) {
    return content
  }

  return (
    <Pressable
      accessibilityHint={accessibilityHint}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
    >
      {content}
    </Pressable>
  )
}
