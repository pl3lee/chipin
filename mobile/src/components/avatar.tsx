import { View } from "react-native"

import { AppText } from "./text"

const AVATAR_COLORS = [
  { background: "#E8D9C3", ink: "#4A3B29" },
  { background: "#D9E4CF", ink: "#33452F" },
  { background: "#E7D2C8", ink: "#4B3028" },
  { background: "#D3DFE6", ink: "#2C3E48" },
  { background: "#EADCC6", ink: "#463A28" },
  { background: "#E0D5E8", ink: "#3F3048" },
  { background: "#DDE3CE", ink: "#38402B" },
  { background: "#E9D3D0", ink: "#4A302D" },
] as const

const hash = (value: string) => {
  let result = 0
  for (let index = 0; index < value.length; index++) {
    result = (result * 31 + value.charCodeAt(index)) | 0
  }
  return Math.abs(result)
}

const initials = (name: string) => {
  const parts = name.trim().split(/\s+/).slice(0, 2)
  const letters = parts
    .map((part) => part.charAt(0).toUpperCase())
    .join("")
    .trim()
  return letters === "" ? "?" : letters
}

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
  const color =
    AVATAR_COLORS[hash(id) % AVATAR_COLORS.length] ?? AVATAR_COLORS[0]

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no"
      style={{
        alignItems: "center",
        backgroundColor: color.background,
        borderColor: isPlaceholder ? color.ink : "transparent",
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
        {initials(name)}
      </AppText>
    </View>
  )
}
