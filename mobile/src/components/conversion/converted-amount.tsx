import type { StyleProp, TextStyle } from "react-native"

import { AppText } from "@/components/text"
import type { ConvertedBalancesBody } from "@/generated/api/model"
import { approximateMoney, approximateMoneyLabel } from "@/lib/conversion"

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
    <AppText
      accessibilityLabel={approximateMoneyLabel(
        converted.amount_minor,
        converted.currency,
        converted.rates_date
      )}
      style={style}
      tone="muted"
      variant={variant}
    >
      {approximateMoney(converted.amount_minor, converted.currency)}
    </AppText>
  )
}
