import type { StyleProp, TextStyle } from "react-native"

import { formatMoney } from "@/lib/money"
import type { TextVariant } from "./text"
import { AppText } from "./text"

export type MoneyTone = "auto" | "muted" | "owe" | "owed"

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
      style={[{ fontVariant: ["tabular-nums"] }, style]}
      tone={resolvedTone === "muted" ? "muted" : resolvedTone}
      variant={variant}
    >
      {formatMoney(amountMinor, currency, { signDisplay })}
    </AppText>
  )
}
