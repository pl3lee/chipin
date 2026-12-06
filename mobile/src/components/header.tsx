import { Ionicons } from "@expo/vector-icons"
import type { ReactNode } from "react"
import { Pressable, View } from "react-native"

import { useTheme } from "@/theme/use-theme"

import { SkeletonText } from "./skeleton"
import { AppText } from "./text"

const BACK_TARGET = 44
const BACK_MARGIN = -10
const ROW_GAP = 8
const TITLE_INSET = BACK_TARGET + BACK_MARGIN + ROW_GAP
const SUBTITLE_SKELETON_WIDTH = 120

/** The title row is at least 44dp whatever it holds. */
export function ScreenHeader({
  onBack,
  right,
  subtitle,
  subtitleLoading,
  title,
}: {
  onBack?: () => void
  right?: ReactNode
  subtitle?: string
  subtitleLoading?: boolean
  title?: string
}) {
  const { colors } = useTheme()

  return (
    <View style={{ gap: 2 }}>
      <View
        style={{
          alignItems: "center",
          flexDirection: "row",
          gap: ROW_GAP,
          minHeight: BACK_TARGET,
        }}
      >
        {onBack ? (
          <Pressable
            accessibilityLabel="Back"
            accessibilityRole="button"
            hitSlop={8}
            onPress={onBack}
            style={({ pressed }) => ({
              alignItems: "center",
              height: BACK_TARGET,
              justifyContent: "center",
              marginLeft: BACK_MARGIN,
              opacity: pressed ? 0.6 : 1,
              width: BACK_TARGET,
            })}
          >
            <Ionicons color={colors.ink} name="chevron-back" size={26} />
          </Pressable>
        ) : null}
        <View style={{ flex: 1 }}>
          {title === undefined ? null : (
            <AppText
              ellipsizeMode="tail"
              numberOfLines={1}
              variant={onBack ? "title" : "display"}
            >
              {title}
            </AppText>
          )}
        </View>
        {right}
      </View>
      {subtitle ? (
        <AppText
          style={{ marginLeft: onBack ? TITLE_INSET : 0 }}
          tone="muted"
          variant="small"
        >
          {subtitle}
        </AppText>
      ) : subtitleLoading ? (
        <View style={{ marginLeft: onBack ? TITLE_INSET : 0 }}>
          <SkeletonText variant="small" width={SUBTITLE_SKELETON_WIDTH} />
        </View>
      ) : null}
    </View>
  )
}
