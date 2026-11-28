import { View } from "react-native"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

const SKELETON_ROWS = [0, 1, 2, 3, 4, 5] as const

export function SkeletonList({ rows = 4 }: { rows?: number }) {
  const { colors } = useTheme()

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ gap: 14 }}
    >
      {SKELETON_ROWS.slice(0, rows).map((row) => (
        <View
          key={`skeleton-${row}`}
          style={{
            backgroundColor: colors.card,
            borderColor: colors.border,
            borderRadius: radii.card,
            borderWidth: 1,
            gap: 10,
            padding: 16,
          }}
        >
          <View
            style={{
              backgroundColor: colors.cardAlt,
              borderRadius: 4,
              height: 14,
              width: "58%",
            }}
          />
          <View
            style={{
              backgroundColor: colors.cardAlt,
              borderRadius: 4,
              height: 11,
              width: "36%",
            }}
          />
        </View>
      ))}
    </View>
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
