import type { ConvertedAmount as ConvertedAmountValue } from "@chipin/core/conversion"
import type { StyleProp, TextStyle } from "react-native"
import { Money } from "@/components/money"
import { AppText } from "@/components/text"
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
        amountMinor={Math.abs(amountMinor)}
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
  converted: ConvertedAmountValue | null | undefined
  style?: StyleProp<TextStyle>
  variant?: "caption" | "small"
}) {
  if (!converted) {
    return null
  }

  const magnitude = Math.abs(converted.amountMinor)

  return (
    <ApproximateMoney
      amountMinor={magnitude}
      currency={converted.currency}
      label={approximateMoneyLabel(
        magnitude,
        converted.currency,
        converted.ratesDate
      )}
      style={style}
      variant={variant}
    />
  )
}
