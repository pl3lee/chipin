import { avatarInitials, avatarPalette } from "@chipin/core/avatar"
import { View } from "react-native"

import { useTheme } from "@/theme/use-theme"

import { AppText } from "./text"

export function Avatar({
  id,
  isPlaceholder = false,
  name,
  size = 40,
}: {
  id: string
  isPlaceholder?: boolean
  name: string
  size?: number
}) {
  const { scheme } = useTheme()
  const color = avatarPalette(id, scheme)

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no"
      style={{
        alignItems: "center",
        backgroundColor: color.background,
        borderColor: color.ink,
        borderRadius: size / 2,
        borderStyle: isPlaceholder ? "dashed" : "solid",
        borderWidth: isPlaceholder ? 1 : 0,
        height: size,
        justifyContent: "center",
        width: size,
      }}
    >
      <AppText
        style={{
          color: color.ink,
          fontFamily: "Geist_500Medium",
          fontSize: size * 0.36,
        }}
      >
        {avatarInitials(name)}
      </AppText>
    </View>
  )
}
