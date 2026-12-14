import { invitePeopleBody } from "@chipin/core/group-invite"
import { Ionicons } from "@expo/vector-icons"
import { Pressable, View } from "react-native"

import { AppText } from "@/components/text"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

export function GroupInviteCard({
  onShare,
  placeholderNames,
}: {
  onShare: () => void
  placeholderNames: readonly string[]
}) {
  const { colors } = useTheme()

  return (
    <View
      style={{
        backgroundColor: colors.card,
        borderColor: colors.border,
        borderRadius: radii.card,
        borderWidth: 1,
        gap: 10,
        padding: 16,
      }}
    >
      <AppText variant="heading">Invite people</AppText>
      <AppText tone="muted" variant="small">
        {invitePeopleBody(placeholderNames)}
      </AppText>
      <Pressable
        accessibilityLabel="Share invite link"
        accessibilityRole="button"
        onPress={onShare}
        style={({ pressed }) => ({
          alignItems: "center",
          borderColor: colors.accent,
          borderRadius: radii.control,
          borderWidth: 1,
          flexDirection: "row",
          gap: 8,
          justifyContent: "center",
          minHeight: 48,
          opacity: pressed ? 0.6 : 1,
          paddingHorizontal: 16,
        })}
      >
        <Ionicons color={colors.accent} name="link" size={18} />
        <AppText tone="accent" variant="heading">
          Share invite link
        </AppText>
      </Pressable>
    </View>
  )
}
