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

function SectionHeader({
  action,
  description,
  title,
}: {
  action?: ReactNode
  description?: ReactNode
  title: ReactNode
}) {
  return (
    <View style={{ gap: 4 }}>
      <View
        style={{
          alignItems: "center",
          flexDirection: "row",
          gap: 8,
          justifyContent: "space-between",
        }}
      >
        <View style={{ flex: 1 }}>{title}</View>
        {action}
      </View>
      {description}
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
      <SectionHeader
        action={action}
        description={
          description ? (
            <AppText tone="muted" variant="caption">
              {description}
            </AppText>
          ) : null
        }
        title={<AppText variant="heading">{title}</AppText>}
      />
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
      <SectionHeader
        action={action}
        description={<SkeletonText variant="caption" width="85%" />}
        title={<SkeletonText variant="heading" width={120} />}
      />
      {children}
    </SectionFrame>
  )
}
