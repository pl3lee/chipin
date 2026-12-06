import type { TextProps, TextStyle } from "react-native"
import { Text } from "react-native"
import type { ThemeColors } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

export type TextTone =
  | "accent"
  | "ink"
  | "inverse"
  | "muted"
  | "onAccent"
  | "owe"
  | "owed"

export type TextVariant =
  | "body"
  | "caption"
  | "display"
  | "heading"
  | "mono"
  | "money"
  | "moneyLarge"
  | "small"
  | "title"

export const textVariants: Record<TextVariant, TextStyle> = {
  body: { fontFamily: "Geist_400Regular", fontSize: 16 },
  caption: { fontFamily: "Geist_400Regular", fontSize: 12 },
  display: {
    fontFamily: "BricolageGrotesque_600SemiBold",
    fontSize: 30,
    letterSpacing: -0.6,
    lineHeight: 36,
  },
  heading: { fontFamily: "Geist_500Medium", fontSize: 17 },
  mono: { fontFamily: "GeistMono_400Regular", fontSize: 14 },
  money: { fontFamily: "GeistMono_400Regular", fontSize: 15 },
  moneyLarge: {
    fontFamily: "BricolageGrotesque_600SemiBold",
    fontSize: 30,
    letterSpacing: -0.6,
  },
  small: { fontFamily: "Geist_400Regular", fontSize: 14 },
  title: {
    fontFamily: "BricolageGrotesque_600SemiBold",
    fontSize: 24,
    letterSpacing: -0.4,
    lineHeight: 30,
  },
}

const toneKey: Record<TextTone, keyof ThemeColors> = {
  accent: "accent",
  ink: "ink",
  inverse: "inverse",
  muted: "muted",
  onAccent: "onAccent",
  owe: "owe",
  owed: "owed",
}

export type AppTextProps = TextProps & {
  tone?: TextTone
  variant?: TextVariant
}

export function AppText({
  tone = "ink",
  variant = "body",
  style,
  ...rest
}: AppTextProps) {
  const { colors } = useTheme()

  return (
    <Text
      {...rest}
      style={[textVariants[variant], { color: colors[toneKey[tone]] }, style]}
    />
  )
}
