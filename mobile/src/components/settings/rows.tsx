import { Ionicons } from "@expo/vector-icons"
import type { ReactNode } from "react"
import type { DimensionValue, ViewStyle } from "react-native"
import { ActivityIndicator, Pressable, View } from "react-native"

import {
  SkeletonBlock,
  SkeletonCircle,
  SkeletonText,
} from "@/components/skeleton"
import { AppText, type TextTone } from "@/components/text"
import type { ThemeColors } from "@/theme/tokens"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

const ROW_FRAME: ViewStyle = {
  alignItems: "center",
  flexDirection: "row",
  gap: 12,
  minHeight: 56,
  paddingHorizontal: 14,
  paddingVertical: 12,
}
const LEADING_SIZE = 40
const CHEVRON_SIZE = 18

const groupCard = (colors: ThemeColors): ViewStyle => ({
  backgroundColor: colors.border,
  borderColor: colors.border,
  borderRadius: radii.card,
  borderWidth: 1,
  gap: 1,
  overflow: "hidden",
})

const block = (colors: ThemeColors, gap: number): ViewStyle => ({
  backgroundColor: colors.card,
  gap,
  padding: 16,
})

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
      <View style={groupCard(colors)}>{children}</View>
    </View>
  )
}

export function SettingsGroupSkeleton({
  children,
  title,
}: {
  children: ReactNode
  title?: DimensionValue
}) {
  const { colors } = useTheme()

  return (
    <View style={{ gap: 8 }}>
      {title ? <SkeletonText variant="small" width={title} /> : null}
      <View style={groupCard(colors)}>{children}</View>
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

  return <View style={block(colors, gap)}>{children}</View>
}

export function SettingsRow({
  accessibilityHint,
  badge,
  destructive = false,
  detail,
  disabled = false,
  label,
  leading,
  loading = false,
  note,
  noteTone = "muted",
  onPress,
  right,
}: {
  accessibilityHint?: string
  badge?: string
  destructive?: boolean
  detail?: string
  disabled?: boolean
  label: string
  leading?: ReactNode
  loading?: boolean
  note?: string
  noteTone?: TextTone
  onPress?: () => void
  right?: ReactNode
}) {
  const { colors } = useTheme()
  const content = (
    <View style={[ROW_FRAME, { backgroundColor: colors.card }]}>
      {leading}
      <View style={{ flex: 1, gap: 2 }}>
        <AppText tone={destructive ? "owe" : "ink"} variant="body">
          {label}
        </AppText>
        {detail ? (
          <AppText numberOfLines={2} tone="muted" variant="caption">
            {detail}
          </AppText>
        ) : null}
        {badge ? (
          <View
            style={{
              alignSelf: "flex-start",
              backgroundColor: colors.accentSoft,
              borderRadius: radii.pill,
              marginTop: 2,
              paddingHorizontal: 8,
              paddingVertical: 2,
            }}
          >
            <AppText tone="accent" variant="caption">
              {badge}
            </AppText>
          </View>
        ) : null}
        {note ? (
          <AppText style={{ marginTop: 4 }} tone={noteTone} variant="caption">
            {note}
          </AppText>
        ) : null}
      </View>
      {loading ? (
        <ActivityIndicator color={colors.accent} />
      ) : right !== undefined ? (
        right
      ) : onPress && !destructive ? (
        <Ionicons
          color={colors.muted}
          name="chevron-forward"
          size={CHEVRON_SIZE}
        />
      ) : null}
    </View>
  )

  if (!onPress) {
    return content
  }

  return (
    <Pressable
      accessibilityHint={accessibilityHint}
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || loading }}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => ({
        opacity: pressed || disabled || loading ? 0.6 : 1,
      })}
    >
      {content}
    </Pressable>
  )
}

export function SettingsRowSkeleton({
  leading = false,
  trailing,
}: {
  leading?: boolean
  trailing?: ReactNode
}) {
  const { colors } = useTheme()

  return (
    <View style={[ROW_FRAME, { backgroundColor: colors.card }]}>
      {leading ? <SkeletonCircle size={LEADING_SIZE} /> : null}
      <View style={{ flex: 1, gap: 2 }}>
        <SkeletonText variant="body" width="45%" />
        <SkeletonText variant="caption" width="65%" />
      </View>
      {trailing ?? (
        <SkeletonBlock height={CHEVRON_SIZE} radius={9} width={CHEVRON_SIZE} />
      )}
    </View>
  )
}
