import type { ReactNode } from "react"
import { View } from "react-native"

import { SectionLabel, SectionLabelSkeleton } from "@/components/section-label"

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
      <SectionLabel>{detail ? `${title} ${detail}` : title}</SectionLabel>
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
