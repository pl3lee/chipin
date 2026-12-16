import { Ionicons } from "@expo/vector-icons"
import { Pressable } from "react-native"

import { AppText } from "@/components/text"
import { useTheme } from "@/theme/use-theme"

export function ProviderButton({
  busy,
  icon,
  label,
  onPress,
}: {
  busy: boolean
  icon: "logo-google" | "mail-outline"
  label: string
  onPress: () => void
}) {
  const { colors } = useTheme()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: busy }}
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => ({
        alignItems: "center",
        backgroundColor: colors.card,
        borderColor: colors.border,
        borderRadius: 10,
        borderWidth: 1,
        flexDirection: "row",
        gap: 10,
        justifyContent: "center",
        minHeight: 48,
        opacity: pressed || busy ? 0.65 : 1,
        paddingHorizontal: 18,
      })}
    >
      <Ionicons color={colors.ink} name={icon} size={18} />
      <AppText variant="heading">{label}</AppText>
    </Pressable>
  )
}
