import { Ionicons } from "@expo/vector-icons"
import { Pressable, View } from "react-native"

import { AppText } from "@/components/text"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

export function Chip({
  label,
  onPress,
  onRemove,
  removeLabel,
  selected = false,
}: {
  label: string
  onPress?: () => void
  onRemove?: () => void
  removeLabel?: string
  selected?: boolean
}) {
  const { colors } = useTheme()

  const content = (
    <View
      style={{
        alignItems: "center",
        backgroundColor: selected ? colors.accentSoft : colors.card,
        borderColor: selected ? colors.accent : colors.border,
        borderRadius: radii.pill,
        borderWidth: 1,
        flexDirection: "row",
        gap: 6,
        maxWidth: "100%",
        minHeight: 44,
        paddingLeft: 12,
        paddingRight: onRemove ? 4 : 12,
      }}
    >
      <AppText
        numberOfLines={1}
        style={{ flexShrink: 1 }}
        tone={selected ? "accent" : "ink"}
        variant="small"
      >
        {label}
      </AppText>
      {onRemove ? (
        <Pressable
          accessibilityLabel={removeLabel ?? `Remove ${label}`}
          accessibilityRole="button"
          hitSlop={8}
          onPress={onRemove}
          style={({ pressed }) => ({
            alignItems: "center",
            height: 28,
            justifyContent: "center",
            opacity: pressed ? 0.5 : 1,
            width: 28,
          })}
        >
          <Ionicons color={colors.muted} name="close" size={16} />
        </Pressable>
      ) : null}
    </View>
  )

  if (!onPress) {
    return content
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
    >
      {content}
    </Pressable>
  )
}
