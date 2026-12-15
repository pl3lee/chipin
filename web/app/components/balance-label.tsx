import {
  BALANCE_STATUS_SETTLED_UP,
  BALANCE_STATUS_YOU_ARE_OWED,
  BALANCE_STATUS_YOU_OWE,
} from "@chipin/core/friend"

import { Money } from "~/components/money"
import { cn } from "~/lib/utils"

export type BalanceLabelProps = {
  amountMinor: number
  currency: string
  className?: string
}

export function BalanceLabel({
  amountMinor,
  currency,
  className,
}: BalanceLabelProps) {
  if (amountMinor === 0) {
    return (
      <span className={cn("text-muted-foreground text-sm", className)}>
        {BALANCE_STATUS_SETTLED_UP}
      </span>
    )
  }

  const isOwed = amountMinor > 0

  return (
    <span
      className={cn(
        "inline-flex flex-wrap items-baseline gap-1 text-sm",
        isOwed ? "text-owed" : "text-owe",
        className
      )}
    >
      {isOwed ? BALANCE_STATUS_YOU_ARE_OWED : BALANCE_STATUS_YOU_OWE}
      <Money
        amountMinor={Math.abs(amountMinor)}
        className="font-medium"
        currency={currency}
        tone={isOwed ? "owed" : "owe"}
      />
    </span>
  )
}
