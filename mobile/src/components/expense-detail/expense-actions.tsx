import { View } from "react-native"

import { Button } from "@/components/button"

export function ExpenseActions({
  canDuplicate,
  deleting,
  deleted,
  onDelete,
  onDuplicate,
  onEdit,
  onRestore,
  restoring,
}: {
  canDuplicate: boolean
  deleted: boolean
  deleting: boolean
  onDelete: () => void
  onDuplicate: () => void
  onEdit: () => void
  onRestore: () => void
  restoring: boolean
}) {
  if (deleted) {
    return (
      <Button
        disabled={restoring}
        label="Restore"
        loading={restoring}
        onPress={onRestore}
      />
    )
  }

  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: "row", gap: 10 }}>
        <Button
          disabled={deleting}
          label="Edit"
          onPress={onEdit}
          style={{ flex: 1 }}
          variant="secondary"
        />
        {canDuplicate ? (
          <Button
            disabled={deleting}
            label="Duplicate"
            onPress={onDuplicate}
            style={{ flex: 1 }}
            variant="secondary"
          />
        ) : null}
      </View>
      <Button
        disabled={deleting}
        label="Delete"
        loading={deleting}
        onPress={onDelete}
        variant="destructive"
      />
    </View>
  )
}
