import { Ionicons } from "@expo/vector-icons"
import type { ReactNode } from "react"
import { Pressable, View } from "react-native"

import { useTheme } from "@/theme/use-theme"

import { AppText } from "./text"

/** The title row is at least 44dp whatever it holds. */
export function ScreenHeader({
  onBack,
  right,
  subtitle,
  title,
}: {
  onBack?: () => void
  right?: ReactNode
  subtitle?: string
  title?: string
}) {
  const { colors } = useTheme()

  return (
    <View
      style={{
        alignItems: "center",
        flexDirection: "row",
        gap: 8,
        minHeight: 44,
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
            height: 44,
            justifyContent: "center",
            marginLeft: -10,
            opacity: pressed ? 0.6 : 1,
            width: 44,
          })}
        >
          <Ionicons color={colors.ink} name="chevron-back" size={26} />
        </Pressable>
      ) : null}
      <View style={{ flex: 1, gap: 2 }}>
        {title === undefined ? null : (
          <AppText
            ellipsizeMode="tail"
            numberOfLines={1}
            variant={onBack ? "title" : "display"}
          >
            {title}
          </AppText>
        )}
        {subtitle ? (
          <AppText tone="muted" variant="small">
            {subtitle}
          </AppText>
        ) : null}
      </View>
      {right}
    </View>
  )
}
