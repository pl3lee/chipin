import type { ReactNode } from "react"
import { View } from "react-native"

import { Button } from "./button"
import { AppText } from "./text"

type EmptyStateProps = {
  body?: string
  title: string
} & (
  | { actionLabel: string; actions?: never; onAction: () => void }
  | { actionLabel?: never; actions?: ReactNode; onAction?: never }
)

export function EmptyState({
  actionLabel,
  actions,
  body,
  onAction,
  title,
}: EmptyStateProps) {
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
