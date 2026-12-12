import type { ConvertedAmount } from "@chipin/core/conversion"
import { Money } from "~/components/money"
import { cn } from "~/lib/utils"

import { convertedAtRates, ratesDateLabel } from "./conversion"

export type ApproxAmountProps = {
  className?: string
  converted: ConvertedAmount | null
}

export function ApproxAmount({ className, converted }: ApproxAmountProps) {
  if (!converted || converted.amountMinor === 0) {
    return null
  }

  return (
    <span
      className={cn("text-muted-foreground text-xs", className)}
      title={convertedAtRates(converted.ratesDate)}
    >
      <span aria-hidden>≈ </span>
      <span className="sr-only">approximately </span>
      <Money
        amountMinor={Math.abs(converted.amountMinor)}
        currency={converted.currency}
        tone="muted"
      />
      <span className="sr-only">
        {" "}
        converted at rates of {ratesDateLabel(converted.ratesDate)}
      </span>
    </span>
  )
}
