import type { ReactNode } from "react"
import { View } from "react-native"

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
    <View style={{ gap: 10 }}>
      <View
        style={{
          alignItems: "baseline",
          flexDirection: "row",
          flexWrap: "wrap",
          gap: 6,
        }}
      >
        <AppText variant="heading">{title}</AppText>
        {detail ? (
          <AppText tone="muted" variant="small">
            {detail}
          </AppText>
        ) : null}
      </View>
      {children}
    </View>
  )
}
