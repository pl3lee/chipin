import { AppText } from "@/components/text"
import { formatMoney } from "@/lib/money"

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
