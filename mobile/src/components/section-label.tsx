import type { DimensionValue } from "react-native"
import { View } from "react-native"

import { SkeletonText } from "@/components/skeleton"

import { AppText } from "./text"

export function SectionLabel({ children }: { children: string }) {
  return (
    <AppText style={{ marginBottom: 8 }} tone="muted" variant="small">
      {children}
    </AppText>
  )
}

export function SectionLabelSkeleton({
  width = 80,
}: {
  width?: DimensionValue
}) {
  return (
    <View style={{ marginBottom: 8 }}>
      <SkeletonText variant="small" width={width} />
    </View>
  )
}
