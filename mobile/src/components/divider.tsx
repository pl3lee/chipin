import { View } from "react-native"

import { useTheme } from "@/theme/use-theme"

export function Divider() {
  const { colors } = useTheme()
  return <View style={{ backgroundColor: colors.border, height: 1 }} />
}
