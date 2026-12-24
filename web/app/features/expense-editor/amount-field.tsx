import { evaluateAmountExpression } from "@chipin/core/amount-expression"
import { CURRENCY_OPTIONS } from "@chipin/core/currencies"
import { currencySymbol, formatMoney } from "@chipin/core/money"
import { rateHintSwitchLabel } from "@chipin/core/rate-hint"
import { CircleAlert } from "lucide-react"
import { useRef } from "react"
import { Money } from "~/components/money"
import { Button } from "~/components/ui/button"
import { Input } from "~/components/ui/input"
import { nativeControlClassName } from "~/components/ui/native-field"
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
  rateStatus: string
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
  rateStatus,
}: AmountFieldProps) {
  const amountRef = useRef<HTMLInputElement>(null)
  const result = evaluateAmountExpression(amount, currency)
  const evaluated =
    !itemized && EXPRESSION_PATTERN.test(amount) && result.ok
      ? `= ${formatMoney(result.amountMinor, currency)}`
      : null

  return (
    <div className="space-y-1.5" id="expense-amount">
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          {itemized ? null : (
            <span
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 font-mono text-muted-foreground text-sm"
            >
              {currencySymbol(currency)}
            </span>
          )}
          <Input
            aria-describedby={error ? "expense-amount-error" : undefined}
            aria-invalid={error ? true : undefined}
            aria-label={`Amount in ${currency}`}
            className={cn(
              "h-12 font-mono text-lg",
              !itemized &&
                (currencySymbol(currency).length > 2 ? "pl-12" : "pl-8"),
              evaluated && "pr-24",
              error && "border-destructive"
            )}
            disabled={itemized}
            inputMode="decimal"
            onChange={(event) => onAmountChange(event.target.value)}
            placeholder="0.00"
            ref={amountRef}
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
          aria-describedby={error ? "expense-amount-error" : undefined}
          aria-invalid={error ? true : undefined}
          aria-label="Currency"
          className={cn(nativeControlClassName, "h-12 w-24 font-mono")}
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
        <Button
          aria-label={rateHintSwitchLabel(
            rateHint.convertedMinor,
            rateHint.targetCurrency
          )}
          className="min-h-11 max-w-full gap-1.5 whitespace-normal text-left"
          variant="outline"
          size="sm"
          onClick={() => {
            onUseRateHint()
            amountRef.current?.focus()
          }}
          type="button"
        >
          <span>Use</span>
          <Money
            amountMinor={rateHint.convertedMinor}
            currency={rateHint.targetCurrency}
          />
          <span>in {rateHint.targetCurrency}</span>
        </Button>
      ) : null}
      <p className="sr-only" role="status">
        {rateStatus}
      </p>
      {error ? (
        <p
          className="flex items-center gap-1.5 text-destructive text-xs"
          id="expense-amount-error"
        >
          <CircleAlert className="size-3.5 shrink-0" />
          {error}
        </p>
      ) : null}
    </div>
  )
}
