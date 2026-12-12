import { evaluateAmountExpression } from "@chipin/core/amount-expression"
import { CURRENCY_OPTIONS } from "@chipin/core/currencies"
import { formatMoney } from "@chipin/core/money"
import { Money } from "~/components/money"
import { Input } from "~/components/ui/input"
import { cn } from "~/lib/utils"
import type { RateHint } from "./use-rate-hint"

export type AmountFieldProps = {
  amount: string
  currency: string
  error?: string | null
  itemized: boolean
  itemizedTotalMinor: number
  onAmountChange: (value: string) => void
  onCurrencyChange: (currency: string) => void
  onUseRateHint: () => void
  rateHint: RateHint | null
}

const EXPRESSION_PATTERN = /[+\-*/()]/

export function AmountField({
  amount,
  currency,
  error,
  itemized,
  itemizedTotalMinor,
  onAmountChange,
  onCurrencyChange,
  onUseRateHint,
  rateHint,
}: AmountFieldProps) {
  const result = evaluateAmountExpression(amount, currency)
  const evaluated =
    !itemized && EXPRESSION_PATTERN.test(amount) && result.ok
      ? `= ${formatMoney(result.amountMinor, currency)}`
      : null

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Input
            aria-label={`Amount in ${currency}`}
            className={cn("h-12 font-mono text-lg", evaluated && "pr-24")}
            disabled={itemized}
            inputMode="decimal"
            onChange={(event) => onAmountChange(event.target.value)}
            placeholder="0.00"
            value={
              itemized ? formatMoney(itemizedTotalMinor, currency) : amount
            }
          />
          {evaluated ? (
            <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center font-mono text-muted-foreground text-sm">
              {evaluated}
            </span>
          ) : null}
        </div>
        <select
          aria-label="Currency"
          className="h-12 w-28 rounded-md border border-input bg-card px-2 font-mono text-sm"
          onChange={(event) => onCurrencyChange(event.target.value)}
          value={currency}
        >
          {CURRENCY_OPTIONS.map((option) => (
            <option key={option.code} value={option.code}>
              {option.code}
            </option>
          ))}
        </select>
      </div>
      {rateHint ? (
        <button
          className="text-left text-muted-foreground text-xs hover:underline"
          onClick={onUseRateHint}
          type="button"
        >
          <span aria-hidden>≈ </span>
          <span className="sr-only">Use </span>
          <Money
            amountMinor={rateHint.convertedMinor}
            currency={rateHint.targetCurrency}
            tone="muted"
          />
          {" at today's rate"}
        </button>
      ) : null}
      {error ? <p className="text-destructive text-xs">{error}</p> : null}
    </div>
  )
}
