import { Ionicons } from "@expo/vector-icons"
import { Pressable, View } from "react-native"

import { useTheme } from "@/theme/use-theme"

import { AppText } from "./text"

/**
 * The shared sheet header: the title on the left gutter and one Close action
 * at the right, matching the Sheet already used by the pickers and editors.
 * Sheet bodies that build their own panel render this at the top so every
 * sheet closes from the same place.
 */
export function SheetHeader({
  closeLabel = "Close",
  onClose,
  title,
}: {
  closeLabel?: string
  onClose: () => void
  title: string
}) {
  const { colors } = useTheme()

  return (
    <View
      style={{
        alignItems: "center",
        flexDirection: "row",
        gap: 8,
        paddingBottom: 8,
        paddingHorizontal: 20,
        paddingTop: 16,
      }}
    >
      <AppText style={{ flex: 1 }} variant="title">
        {title}
      </AppText>
      <Pressable
        accessibilityLabel={closeLabel}
        accessibilityRole="button"
        hitSlop={8}
        onPress={onClose}
        style={({ pressed }) => ({
          alignItems: "center",
          height: 44,
          justifyContent: "center",
          opacity: pressed ? 0.6 : 1,
          width: 44,
        })}
      >
        <Ionicons color={colors.muted} name="close" size={24} />
      </Pressable>
    </View>
  )
}
