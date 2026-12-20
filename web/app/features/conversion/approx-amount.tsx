import type { ConvertedAmount } from "@chipin/core/conversion"
import {
  BALANCE_STATUS_YOU_ARE_OWED,
  BALANCE_STATUS_YOU_OWE,
} from "@chipin/core/friend"
import { Money } from "~/components/money"
import { cn } from "~/lib/utils"

import { convertedAtRates, ratesDateLabel } from "./conversion"

export type ApproxAmountProps = {
  className?: string
  converted: ConvertedAmount | null
  direction?: "owe" | "owed" | null
  directionWords?: string
  estimatedNet?: boolean
}

const lowerFirst = (text: string) =>
  text.length === 0 ? text : text[0].toLowerCase() + text.slice(1)

export function ApproxAmount({
  className,
  converted,
  direction = null,
  directionWords,
  estimatedNet = false,
}: ApproxAmountProps) {
  if (!converted || (!estimatedNet && converted.amountMinor === 0)) {
    return null
  }

  return (
    <span
      className={cn("text-muted-foreground text-xs", className)}
      title={convertedAtRates(converted.ratesDate)}
    >
      {estimatedNet ? (
        <span>Estimated net · </span>
      ) : (
        <>
          <span aria-hidden>≈ </span>
          <span className="sr-only">approximately </span>
        </>
      )}
      {directionWords ? (
        <span>{lowerFirst(directionWords)} </span>
      ) : direction ? (
        <span>
          {lowerFirst(
            direction === "owed"
              ? BALANCE_STATUS_YOU_ARE_OWED
              : BALANCE_STATUS_YOU_OWE
          )}{" "}
        </span>
      ) : null}
      <Money
        amountMinor={Math.abs(converted.amountMinor)}
        currency={converted.currency}
        tone="muted"
      />
      <span className={estimatedNet ? undefined : "sr-only"}>
        {" "}
        converted at rates of {ratesDateLabel(converted.ratesDate)}
      </span>
    </span>
  )
}
