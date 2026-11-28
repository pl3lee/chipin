import type { ReactNode } from "react"
import { View } from "react-native"

import { AppText } from "@/components/text"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

export function SettingsSection({
  action,
  children,
  description,
  title,
}: {
  action?: ReactNode
  children: ReactNode
  description?: string
  title: string
}) {
  const { colors } = useTheme()

  return (
    <View
      style={{
        backgroundColor: colors.card,
        borderColor: colors.border,
        borderRadius: radii.card,
        borderWidth: 1,
        gap: 12,
        padding: 16,
      }}
    >
      <View style={{ gap: 4 }}>
        <View
          style={{
            alignItems: "center",
            flexDirection: "row",
            gap: 8,
            justifyContent: "space-between",
          }}
        >
          <AppText style={{ flex: 1 }} variant="heading">
            {title}
          </AppText>
          {action}
        </View>
        {description ? (
          <AppText tone="muted" variant="caption">
            {description}
          </AppText>
        ) : null}
      </View>
      {children}
    </View>
  )
}
