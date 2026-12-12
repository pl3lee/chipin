import { formatMoney } from "@chipin/core/money"
import { AppText } from "@/components/text"

export function PlainMoney({
  amountMinor,
  currency,
}: {
  amountMinor: number
  currency: string
}) {
  return (
    <AppText style={{ fontVariant: ["tabular-nums"] }} variant="money">
      {formatMoney(amountMinor, currency)}
    </AppText>
  )
}
