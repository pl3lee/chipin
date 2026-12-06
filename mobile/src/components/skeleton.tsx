import type { DimensionValue } from "react-native"
import { View } from "react-native"

import { AppText, type TextVariant, textVariants } from "@/components/text"
import { useTheme } from "@/theme/use-theme"

const BAR_HEIGHT_RATIO = 0.7

const HIDDEN = {
  accessibilityElementsHidden: true,
  accessible: false,
  importantForAccessibility: "no-hide-descendants",
} as const

export function SkeletonText({
  variant = "body",
  width = "60%",
}: {
  variant?: TextVariant
  width?: DimensionValue
}) {
  const { colors } = useTheme()
  const bar = Math.round(
    (textVariants[variant].fontSize ?? 16) * BAR_HEIGHT_RATIO
  )

  return (
    <View {...HIDDEN} style={{ width }}>
      <AppText
        style={{ color: "transparent", width: "100%" }}
        variant={variant}
      >
        {"\u00A0"}
      </AppText>
      <View
        style={{
          bottom: 0,
          justifyContent: "center",
          left: 0,
          position: "absolute",
          right: 0,
          top: 0,
        }}
      >
        <View
          style={{
            backgroundColor: colors.cardAlt,
            borderRadius: bar / 2,
            height: bar,
          }}
        />
      </View>
    </View>
  )
}

export function SkeletonBlock({
  height = 12,
  radius = 4,
  width = "100%",
}: {
  height?: number
  radius?: number
  width?: DimensionValue
}) {
  const { colors } = useTheme()

  return (
    <View
      {...HIDDEN}
      style={{
        backgroundColor: colors.cardAlt,
        borderRadius: radius,
        height,
        width,
      }}
    />
  )
}

export function SkeletonCircle({ size }: { size: number }) {
  const { colors } = useTheme()

  return (
    <View
      {...HIDDEN}
      style={{
        backgroundColor: colors.cardAlt,
        borderRadius: size / 2,
        height: size,
        width: size,
      }}
    />
  )
}

export function LoadingScreen() {
  const { colors } = useTheme()

  return (
    <View
      style={{
        alignItems: "center",
        backgroundColor: colors.page,
        flex: 1,
        justifyContent: "center",
      }}
    >
      <View
        style={{
          backgroundColor: colors.accent,
          borderRadius: 12,
          height: 24,
          width: 24,
        }}
      />
    </View>
  )
}
