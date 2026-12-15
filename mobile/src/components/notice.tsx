import { Ionicons } from "@expo/vector-icons"
import { Pressable, View } from "react-native"

import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

import { AppText } from "./text"

/**
 * The one shape for a message that belongs to the screen rather than to a field:
 * the same card, icon and tone for a saved change and for a failure, so feedback
 * never looks like two different features.
 */
export function Notice({
  message,
  onRetry,
  retryLabel = "Try again",
  tone,
}: {
  message: string
  onRetry?: () => void
  retryLabel?: string
  tone: "error" | "info" | "success"
}) {
  const { colors } = useTheme()
  const failed = tone === "error"
  const info = tone === "info"

  return (
    <View
      accessibilityLiveRegion="polite"
      style={{
        alignItems: "flex-start",
        backgroundColor: failed
          ? colors.oweSoft
          : info
            ? colors.accentSoft
            : colors.owedSoft,
        borderColor: info ? colors.accent : "transparent",
        borderRadius: radii.card,
        borderWidth: info ? 1 : 0,
        flexDirection: "row",
        gap: 10,
        padding: 14,
      }}
    >
      <Ionicons
        color={failed ? colors.owe : info ? colors.accent : colors.owed}
        name={
          failed
            ? "alert-circle"
            : info
              ? "information-circle"
              : "checkmark-circle"
        }
        size={18}
        style={{ marginTop: 2 }}
      />
      <View style={{ flex: 1, gap: 8 }}>
        <AppText
          tone={failed ? "owe" : info ? "accent" : "owed"}
          variant="small"
        >
          {message}
        </AppText>
        {onRetry ? (
          <Pressable
            accessibilityRole="button"
            hitSlop={8}
            onPress={onRetry}
            style={({ pressed }) => ({
              alignSelf: "flex-start",
              justifyContent: "center",
              minHeight: 44,
              opacity: pressed ? 0.6 : 1,
            })}
          >
            <AppText
              tone={failed ? "owe" : info ? "accent" : "owed"}
              variant="heading"
            >
              {retryLabel}
            </AppText>
          </Pressable>
        ) : null}
      </View>
    </View>
  )
}
