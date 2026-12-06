import type { StyleProp, TextStyle } from "react-native"

import { Money } from "@/components/money"
import { AppText } from "@/components/text"
import type { ConvertedBalancesBody } from "@/generated/api/model"
import { approximateMoneyLabel } from "@/lib/conversion"

/** "≈ $25.00": the mark and the amount, the amount on the mono face. */
export function ApproximateMoney({
  amountMinor,
  currency,
  label,
  style,
  variant = "caption",
}: {
  amountMinor: number
  currency: string
  label?: string
  style?: StyleProp<TextStyle>
  variant?: "caption" | "small"
}) {
  return (
    <AppText
      accessibilityLabel={label}
      style={style}
      tone="muted"
      variant={variant}
    >
      {"≈ "}
      <Money
        amountMinor={amountMinor}
        currency={currency}
        tone="muted"
        variant={variant}
      />
    </AppText>
  )
}

export function ConvertedAmount({
  converted,
  style,
  variant = "caption",
}: {
  converted: ConvertedBalancesBody | null | undefined
  style?: StyleProp<TextStyle>
  variant?: "caption" | "small"
}) {
  if (!converted) {
    return null
  }

  return (
    <ApproximateMoney
      amountMinor={converted.amount_minor}
      currency={converted.currency}
      label={approximateMoneyLabel(
        converted.amount_minor,
        converted.currency,
        converted.rates_date
      )}
      style={style}
      variant={variant}
    />
  )
}
