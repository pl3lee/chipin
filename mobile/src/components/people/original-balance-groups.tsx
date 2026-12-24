import {
  BALANCE_STATUS_YOU_ARE_OWED,
  BALANCE_STATUS_YOU_OWE,
  friendBalanceClaims,
} from "@chipin/core/friend"
import type { MoneyBody } from "@chipin/core/generated/model"
import { View } from "react-native"
import { Money } from "@/components/money"
import { AppText } from "@/components/text"

const directions = [
  { direction: "owed", label: BALANCE_STATUS_YOU_ARE_OWED },
  { direction: "owe", label: BALANCE_STATUS_YOU_OWE },
] as const

export function OriginalBalanceGroups({
  balances,
  variant = "small",
}: {
  balances: readonly MoneyBody[] | null | undefined
  variant?: "body" | "small"
}) {
  const claims = friendBalanceClaims(balances)

  return (
    <View style={{ gap: 2 }}>
      {directions.map(({ direction, label }) => {
        const amounts = claims.filter((claim) => claim.direction === direction)
        return amounts.length === 0 ? null : (
          <AppText key={direction} tone="muted" variant={variant}>
            {label}{" "}
            {amounts.map((amount, index) => (
              <AppText key={amount.currency} tone="muted" variant={variant}>
                {index > 0 ? " and " : ""}
                <Money
                  amountMinor={Math.abs(amount.amountMinor)}
                  currency={amount.currency}
                  tone={direction}
                  variant={variant}
                />
              </AppText>
            ))}
          </AppText>
        )
      })}
    </View>
  )
}
