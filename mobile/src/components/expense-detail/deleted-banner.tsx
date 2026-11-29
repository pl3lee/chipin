import { View } from "react-native"

import { Button } from "@/components/button"
import { AppText } from "@/components/text"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

export function DeletedBanner({
  message = "This expense is in the bin.",
  onRestore,
  restoring,
}: {
  message?: string
  onRestore: () => void
  restoring: boolean
}) {
  const { colors } = useTheme()

  return (
    <View
      style={{
        alignItems: "center",
        backgroundColor: colors.oweSoft,
        borderRadius: radii.control,
        flexDirection: "row",
        gap: 12,
        paddingHorizontal: 14,
        paddingVertical: 10,
      }}
    >
      <AppText style={{ flex: 1 }} tone="owe" variant="small">
        {message}
      </AppText>
      <Button
        disabled={restoring}
        label="Restore"
        loading={restoring}
        onPress={onRestore}
        variant="secondary"
      />
    </View>
  )
}
