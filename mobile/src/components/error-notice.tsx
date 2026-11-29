import { Pressable, View } from "react-native"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

import { AppText } from "./text"

export function ErrorNotice({
  message,
  onRetry,
  retryLabel = "Try again",
}: {
  message: string
  onRetry?: () => void
  retryLabel?: string
}) {
  const { colors } = useTheme()

  return (
    <View
      accessibilityLiveRegion="polite"
      style={{
        backgroundColor: colors.oweSoft,
        borderRadius: radii.card,
        gap: 8,
        padding: 14,
      }}
    >
      <AppText tone="owe" variant="small">
        {message}
      </AppText>
      {onRetry ? (
        <Pressable
          accessibilityRole="button"
          hitSlop={8}
          onPress={onRetry}
          style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
        >
          <AppText tone="owe" variant="heading">
            {retryLabel}
          </AppText>
        </Pressable>
      ) : null}
    </View>
  )
}
