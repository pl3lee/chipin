import { View, type ViewStyle } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { Button, ButtonSkeleton } from "@/components/button"
import type { ThemeColors } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

const ACTIONS_GAP = 10

export const expenseActionsFooterFrame = (colors: ThemeColors): ViewStyle => ({
  borderTopColor: colors.border,
  borderTopWidth: 1,
  paddingHorizontal: 20,
  paddingTop: 12,
})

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
    <View style={{ gap: ACTIONS_GAP }}>
      <View style={{ flexDirection: "row", gap: ACTIONS_GAP }}>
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

export function ExpenseActionsSkeleton() {
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()

  return (
    <View
      style={[
        expenseActionsFooterFrame(colors),
        { paddingBottom: insets.bottom },
      ]}
    >
      <View style={{ gap: ACTIONS_GAP }}>
        <View style={{ flexDirection: "row", gap: ACTIONS_GAP }}>
          <View style={{ flex: 1 }}>
            <ButtonSkeleton />
          </View>
          <View style={{ flex: 1 }}>
            <ButtonSkeleton />
          </View>
        </View>
        <ButtonSkeleton />
      </View>
    </View>
  )
}
