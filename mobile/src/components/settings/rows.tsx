import { Ionicons } from "@expo/vector-icons"
import { Children, type ReactNode } from "react"
import type { DimensionValue, ViewStyle } from "react-native"
import { ActivityIndicator, Pressable, View } from "react-native"

import { Divider } from "@/components/divider"
import { SectionLabel, SectionLabelSkeleton } from "@/components/section-label"
import {
  SkeletonBlock,
  SkeletonCircle,
  SkeletonText,
} from "@/components/skeleton"
import { AppText, type TextTone } from "@/components/text"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

const ROW_FRAME: ViewStyle = {
  alignItems: "center",
  flexDirection: "row",
  gap: 12,
  minHeight: 56,
  paddingVertical: 12,
}
const BLOCK_PADDING = 12
const LEADING_SIZE = 40
const CHEVRON_SIZE = 18

function withDividers(children: ReactNode): ReactNode {
  return Children.map(Children.toArray(children), (child, index) => (
    <>
      {index > 0 ? <Divider /> : null}
      {child}
    </>
  ))
}

export function SettingsGroup({
  children,
  title,
}: {
  children: ReactNode
  title?: string
}) {
  return (
    <View>
      {title ? <SectionLabel>{title}</SectionLabel> : null}
      <Divider />
      {withDividers(children)}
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
  return (
    <View>
      {title ? <SectionLabelSkeleton width={title} /> : null}
      <Divider />
      {withDividers(children)}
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
  return <View style={{ gap, paddingVertical: BLOCK_PADDING }}>{children}</View>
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
  stackRight = false,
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
  stackRight?: boolean
}) {
  const { colors } = useTheme()
  const stacked = stackRight && right !== undefined
  const content = (
    <View
      style={[
        ROW_FRAME,
        stacked && { alignItems: "stretch", flexDirection: "column", gap: 8 },
      ]}
    >
      {leading}
      <View style={{ flex: stacked ? undefined : 1, gap: 2 }}>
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
  return (
    <View style={ROW_FRAME}>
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
