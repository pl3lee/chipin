import { View, type ViewStyle } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { Button, ButtonSkeleton } from "@/components/button"
import type { ThemeColors } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

export const expenseActionsFooterFrame = (colors: ThemeColors): ViewStyle => ({
  borderTopColor: colors.border,
  borderTopWidth: 1,
  paddingHorizontal: 20,
  paddingTop: 12,
})

export function ExpenseActions({
  deleted,
  onRestore,
  restoring,
}: {
  deleted: boolean
  onRestore: () => void
  restoring: boolean
}) {
  if (!deleted) {
    return null
  }

  return (
    <Button
      disabled={restoring}
      label="Restore"
      loading={restoring}
      onPress={onRestore}
    />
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
      <ButtonSkeleton />
    </View>
  )
}
