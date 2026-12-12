import { formatMoney } from "@chipin/core/money"
import type { StyleProp, TextStyle } from "react-native"
import { fontFamilies } from "@/theme/tokens"
import type { TextVariant } from "./text"
import { AppText } from "./text"

export type MoneyTone = "auto" | "ink" | "muted" | "owe" | "owed"

const displayVariants: ReadonlySet<TextVariant> = new Set([
  "display",
  "moneyLarge",
  "title",
])

export function Money({
  amountMinor,
  currency,
  signDisplay = "auto",
  style,
  tone = "auto",
  variant = "money",
}: {
  amountMinor: number
  currency: string
  signDisplay?: Intl.NumberFormatOptions["signDisplay"]
  style?: StyleProp<TextStyle>
  tone?: MoneyTone
  variant?: TextVariant
}) {
  const resolvedTone: Exclude<MoneyTone, "auto"> =
    tone === "auto"
      ? amountMinor > 0
        ? "owed"
        : amountMinor < 0
          ? "owe"
          : "muted"
      : tone

  return (
    <AppText
      style={[
        { fontVariant: ["tabular-nums"] },
        displayVariants.has(variant) ? null : { fontFamily: fontFamilies.mono },
        style,
      ]}
      tone={resolvedTone}
      variant={variant}
    >
      {formatMoney(amountMinor, currency, { signDisplay })}
    </AppText>
  )
}
