import {
  type CompactBalanceAmount,
  commonRatesDate,
  compactBalance,
} from "@chipin/core/compact-balance"
import type { ConvertedAmount } from "@chipin/core/conversion"
import {
  BALANCE_STATUS_SETTLED_UP,
  BALANCE_STATUS_YOU_ARE_OWED,
  BALANCE_STATUS_YOU_OWE,
} from "@chipin/core/friend"
import { Info } from "lucide-react"
import type { ReactNode } from "react"
import { Money } from "~/components/money"
import { ratesDateLabel } from "~/features/conversion/conversion"
import { cn } from "~/lib/utils"

export type CompactRatesSummary = {
  date: string
  label: string
}

const quoteDateLabel = (date: string) => ratesDateLabel(date.trim())

export const compactRatesSummary = (
  estimates: readonly (ConvertedAmount | null | undefined)[]
): CompactRatesSummary | null => {
  const date = commonRatesDate(estimates)
  if (date === null) {
    return null
  }
  const targets = [
    ...new Set(
      estimates.flatMap((estimate) =>
        estimate &&
        estimate.ratesDate.trim() === date &&
        estimate.currency.trim() !== ""
          ? [estimate.currency.trim()]
          : []
      )
    ),
  ]
  if (targets.length === 0) {
    return null
  }
  const target = targets.join(" and ")
  return {
    date,
    label: `Estimated in ${target} · Rates dated ${quoteDateLabel(date)}`,
  }
}

const directionLabel = (direction: "owe" | "owed") =>
  direction === "owed" ? BALANCE_STATUS_YOU_ARE_OWED : BALANCE_STATUS_YOU_OWE

function AmountList({
  align = "right",
  amounts,
  direction,
  muted = false,
}: {
  align?: "right" | "responsive"
  amounts: readonly CompactBalanceAmount[]
  direction: "owe" | "owed"
  muted?: boolean
}) {
  return (
    <span
      className={cn(
        "inline-flex min-w-0 max-w-full flex-wrap items-baseline gap-x-1 gap-y-0.5",
        align === "right"
          ? "ml-auto justify-end text-right"
          : "@min-[24rem]:ml-0 ml-auto @min-[24rem]:justify-start justify-end @min-[24rem]:text-left text-right"
      )}
    >
      {amounts.map((amount, index) => (
        <span
          className="inline-flex min-w-0 max-w-full flex-wrap items-baseline gap-x-1"
          key={`${direction}-${amount.currency}-${amount.amountMinor}`}
        >
          {index > 0 ? (
            <>
              <span aria-hidden="true" className="text-muted-foreground">
                +
              </span>
              <span className="sr-only"> plus </span>
            </>
          ) : null}
          <Money
            amountMinor={Math.abs(amount.amountMinor)}
            className="min-w-0 [overflow-wrap:anywhere]"
            currency={amount.currency}
            tone={muted ? "muted" : direction}
          />
        </span>
      ))}
    </span>
  )
}

function OriginalAmounts({
  align,
  amounts,
  direction,
}: {
  align: "right" | "responsive"
  amounts: readonly CompactBalanceAmount[]
  direction: "owe" | "owed"
}) {
  return (
    <div
      className={cn(
        "flex min-w-0 flex-wrap items-baseline gap-x-1 gap-y-0.5 text-muted-foreground text-xs",
        align === "right"
          ? "justify-end text-right"
          : "col-span-full @min-[24rem]:justify-start justify-end @min-[24rem]:text-left text-right"
      )}
    >
      <span className="sr-only">Original amounts: </span>
      <AmountList align={align} amounts={amounts} direction={direction} muted />
    </div>
  )
}

function ApproxMoney({
  amountMinor,
  currency,
  tone,
}: {
  amountMinor: number
  currency: string
  tone: "muted" | "owe" | "owed"
}) {
  return (
    <span className="inline-flex min-w-0 max-w-full flex-wrap items-baseline justify-end gap-x-1 text-right">
      <span aria-hidden="true">≈</span>
      <span className="sr-only">approximately </span>
      <Money
        amountMinor={Math.abs(amountMinor)}
        className="min-w-0 font-medium [overflow-wrap:anywhere]"
        currency={currency}
        tone={tone}
      />
    </span>
  )
}

function EstimateDate({
  ratesDate,
  sharedRatesDate,
}: {
  ratesDate: string
  sharedRatesDate: string | null
}) {
  const label = quoteDateLabel(ratesDate)
  if (label === "") {
    return null
  }
  if (sharedRatesDate !== null && ratesDate.trim() === sharedRatesDate.trim()) {
    return null
  }
  return <span>· rates dated {label}</span>
}

function MixedLine({
  amounts,
  direction,
}: {
  amounts: readonly CompactBalanceAmount[]
  direction: "owe" | "owed"
}) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-sm">
      <span>{directionLabel(direction)}</span>
      <AmountList amounts={amounts} direction={direction} />
    </div>
  )
}

function MixedEstimate({
  converted,
  sharedRatesDate,
}: {
  converted: ConvertedAmount
  sharedRatesDate: string | null
}) {
  const estimatedDirection =
    converted.amountMinor > 0
      ? "owed"
      : converted.amountMinor < 0
        ? "owe"
        : null

  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-muted-foreground text-xs">
      <span>Estimated net</span>
      <span className="ml-auto inline-flex flex-wrap items-baseline justify-end gap-x-1 text-right">
        {estimatedDirection ? (
          <span>{directionLabel(estimatedDirection)}</span>
        ) : null}
        <ApproxMoney
          amountMinor={converted.amountMinor}
          currency={converted.currency}
          tone={estimatedDirection ?? "muted"}
        />
        <EstimateDate
          ratesDate={converted.ratesDate}
          sharedRatesDate={sharedRatesDate}
        />
      </span>
    </div>
  )
}

type CompactBalanceProps = {
  balances: readonly CompactBalanceAmount[]
  converted?: ConvertedAmount | null
  sharedRatesDate?: string | null
  showSingleLabel?: boolean
  stacked?: boolean
  title?: ReactNode
  className?: string
}

export function CompactBalance({
  balances,
  converted = null,
  sharedRatesDate = null,
  showSingleLabel = true,
  stacked = false,
  title,
  className,
}: CompactBalanceProps) {
  const balance = compactBalance(balances, converted)

  if (balance.direction === "settled") {
    return (
      <div className={cn("flex min-w-0 flex-col gap-1", className)}>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          {title ? <div className="min-w-0 max-w-full">{title}</div> : null}
          <span className="ml-auto text-muted-foreground text-sm">
            {BALANCE_STATUS_SETTLED_UP}
          </span>
        </div>
      </div>
    )
  }

  if (balance.direction === "mixed") {
    return (
      <div className={cn("flex min-w-0 flex-col gap-1", className)}>
        {title ? <div className="min-w-0 max-w-full">{title}</div> : null}
        <MixedLine amounts={balance.owed} direction="owed" />
        <MixedLine amounts={balance.owe} direction="owe" />
        {balance.estimate ? (
          <MixedEstimate
            converted={balance.estimate}
            sharedRatesDate={sharedRatesDate}
          />
        ) : null}
      </div>
    )
  }

  const direction = balance.direction
  const originals = direction === "owed" ? balance.owed : balance.owe
  const estimate = balance.estimate
  const label = directionLabel(direction)
  const amount = estimate ? (
    <>
      <ApproxMoney
        amountMinor={estimate.amountMinor}
        currency={estimate.currency}
        tone={estimate.amountMinor === 0 ? "muted" : direction}
      />
      <EstimateDate
        ratesDate={estimate.ratesDate}
        sharedRatesDate={sharedRatesDate}
      />
    </>
  ) : (
    <AmountList amounts={originals} direction={direction} />
  )
  if (title && !stacked) {
    return (
      <div className={cn("@container min-w-0", className)}>
        <div className="grid min-w-0 @min-[24rem]:grid-cols-[minmax(8rem,1fr)_minmax(0,auto)] grid-cols-1 @min-[24rem]:items-baseline gap-x-3 gap-y-1">
          <div className="min-w-0 max-w-full">{title}</div>
          <span className="ml-auto inline-flex min-w-0 max-w-full flex-wrap items-baseline justify-end gap-x-1.5 gap-y-0.5 text-right">
            {showSingleLabel ? (
              <span className="text-sm">{label}</span>
            ) : (
              <span className="sr-only">{label} </span>
            )}
            {amount}
          </span>
          {estimate ? (
            <OriginalAmounts
              align="responsive"
              amounts={originals}
              direction={direction}
            />
          ) : null}
        </div>
      </div>
    )
  }

  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      {title ? <div className="min-w-0 max-w-full">{title}</div> : null}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <span className={showSingleLabel ? "text-sm" : "sr-only"}>
          {label}
          {showSingleLabel ? null : " "}
        </span>
        <span className="ml-auto inline-flex max-w-full flex-wrap items-baseline justify-end gap-x-1.5 gap-y-0.5 text-right">
          {amount}
        </span>
      </div>
      {estimate ? (
        <OriginalAmounts
          align="right"
          amounts={originals}
          direction={direction}
        />
      ) : null}
    </div>
  )
}

export function CompactRatesNote({
  className,
  summary,
}: {
  className?: string
  summary: CompactRatesSummary
}) {
  return (
    <p
      className={cn(
        "flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-muted-foreground text-sm",
        className
      )}
    >
      <Info aria-hidden="true" className="size-4 shrink-0" />
      <span>{summary.label}</span>
    </p>
  )
}
