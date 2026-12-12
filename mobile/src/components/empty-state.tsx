import type { ReactNode } from "react"
import { View } from "react-native"

import { Button } from "./button"
import { AppText } from "./text"

export function EmptyState({
  actionLabel,
  actions,
  body,
  onAction,
  title,
}: {
  actionLabel?: string
  actions?: ReactNode
  body?: string
  onAction?: () => void
  title: string
}) {
  return (
    <View style={{ alignItems: "center", gap: 10, paddingVertical: 36 }}>
      <AppText style={{ textAlign: "center" }} variant="heading">
        {title}
      </AppText>
      {body ? (
        <AppText style={{ textAlign: "center" }} tone="muted" variant="small">
          {body}
        </AppText>
      ) : null}
      {actionLabel && onAction ? (
        <Button
          label={actionLabel}
          onPress={onAction}
          style={{ marginTop: 4 }}
          variant="secondary"
        />
      ) : (
        actions
      )}
    </View>
  )
}
