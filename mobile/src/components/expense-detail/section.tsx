import type { ReactNode } from "react"
import { View } from "react-native"

import { SectionLabel, SectionLabelSkeleton } from "@/components/section-label"
import { AppText } from "@/components/text"

export function DetailSection({
  children,
  detail,
  title,
}: {
  children: ReactNode
  detail?: string
  title: string
}) {
  return (
    <View>
      <View
        style={{
          alignItems: "baseline",
          flexDirection: "row",
          flexWrap: "wrap",
          gap: 6,
        }}
      >
        <SectionLabel>{title}</SectionLabel>
        {detail ? (
          <AppText tone="muted" variant="small">
            {detail}
          </AppText>
        ) : null}
      </View>
      <View style={{ gap: 10 }}>{children}</View>
    </View>
  )
}

export function DetailSectionSkeleton({ children }: { children: ReactNode }) {
  return (
    <View>
      <SectionLabelSkeleton width={70} />
      <View style={{ gap: 10 }}>{children}</View>
    </View>
  )
}
