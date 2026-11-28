import { View } from "react-native"

import { Button } from "@/components/button"

export function ExpenseActions({
  canEdit,
  deleting,
  deleted,
  onDelete,
  onEdit,
  onRestore,
  restoring,
}: {
  canEdit: boolean
  deleted: boolean
  deleting: boolean
  onDelete: () => void
  onEdit: () => void
  onRestore: () => void
  restoring: boolean
}) {
  return (
    <View style={{ flexDirection: "row", gap: 10 }}>
      {deleted ? (
        <Button
          disabled={restoring}
          label="Restore"
          loading={restoring}
          onPress={onRestore}
          style={{ flex: 1 }}
        />
      ) : canEdit ? (
        <>
          <Button
            disabled={deleting}
            label="Edit"
            onPress={onEdit}
            style={{ flex: 1 }}
            variant="secondary"
          />
          <Button
            disabled={deleting}
            label="Delete"
            loading={deleting}
            onPress={onDelete}
            style={{ flex: 1 }}
            variant="destructive"
          />
        </>
      ) : (
        <Button
          disabled={deleting}
          label="Delete"
          loading={deleting}
          onPress={onDelete}
          style={{ flex: 1 }}
          variant="destructive"
        />
      )}
    </View>
  )
}
