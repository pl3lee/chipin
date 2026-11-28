import { Money } from "@/components/money"
import { AppText } from "@/components/text"

export function BalanceLabel({
  amountMinor,
  currency,
}: {
  amountMinor: number
  currency: string
}) {
  if (amountMinor === 0) {
    return (
      <AppText tone="muted" variant="small">
        settled up
      </AppText>
    )
  }

  return (
    <AppText variant="small">
      <AppText tone="muted" variant="small">
        {amountMinor > 0 ? "you are owed " : "you owe "}
      </AppText>
      <Money
        amountMinor={Math.abs(amountMinor)}
        currency={currency}
        tone={amountMinor > 0 ? "owed" : "owe"}
      />
    </AppText>
  )
}
