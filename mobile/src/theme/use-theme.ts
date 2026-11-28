import { useColorScheme } from "react-native"
import type { ThemeColors } from "./tokens"
import { fontFamilies, palettes } from "./tokens"

export type Theme = {
  colors: ThemeColors
  fonts: typeof fontFamilies
  scheme: "dark" | "light"
}

export const useTheme = (): Theme => {
  const scheme = useColorScheme() === "dark" ? "dark" : "light"
  return { colors: palettes[scheme], fonts: fontFamilies, scheme }
}
