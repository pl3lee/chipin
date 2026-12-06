import type { ReactNode } from "react"
import { View } from "react-native"

import { SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

function SectionFrame({ children }: { children: ReactNode }) {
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
      {children}
    </View>
  )
}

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
  return (
    <SectionFrame>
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
    </SectionFrame>
  )
}

export function SettingsSectionSkeleton({
  action,
  children,
}: {
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <SectionFrame>
      <View style={{ gap: 4 }}>
        <View
          style={{
            alignItems: "center",
            flexDirection: "row",
            gap: 8,
            justifyContent: "space-between",
          }}
        >
          <SkeletonText variant="heading" width={120} />
          {action}
        </View>
        <SkeletonText variant="caption" width="85%" />
      </View>
      {children}
    </SectionFrame>
  )
}
