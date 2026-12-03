import { Ionicons } from "@expo/vector-icons"
import type { ReactNode } from "react"
import { Pressable, View } from "react-native"

import { useTheme } from "@/theme/use-theme"

import { AppText } from "./text"

export function ScreenHeader({
  onBack,
  right,
  subtitle,
  title,
}: {
  onBack?: () => void
  right?: ReactNode
  subtitle?: string
  title: string
}) {
  const { colors } = useTheme()

  return (
    <View style={{ gap: 4 }}>
      <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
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
        <AppText
          ellipsizeMode="tail"
          numberOfLines={1}
          style={{ flex: 1 }}
          variant={onBack ? "title" : "display"}
        >
          {title}
        </AppText>
        {right}
      </View>
      {subtitle ? (
        <AppText tone="muted" variant="small">
          {subtitle}
        </AppText>
      ) : null}
    </View>
  )
}
