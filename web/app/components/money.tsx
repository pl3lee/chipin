import { formatMoney } from "@chipin/core/money"
import { cn } from "~/lib/utils"

export type MoneyTone = "auto" | "ink" | "owed" | "owe" | "muted"

export type MoneyProps = {
  amountMinor: number
  currency: string
  tone?: MoneyTone
  signDisplay?: Intl.NumberFormatOptions["signDisplay"]
  className?: string
}

export const toneClassName: Record<Exclude<MoneyTone, "auto">, string> = {
  ink: "text-foreground",
  muted: "text-muted-foreground",
  owe: "text-owe",
  owed: "text-owed",
}

export const resolveMoneyTone = (
  amountMinor: number,
  tone: MoneyTone
): Exclude<MoneyTone, "auto"> => {
  if (tone !== "auto") {
    return tone
  }

  if (amountMinor > 0) {
    return "owed"
  }

  return amountMinor < 0 ? "owe" : "muted"
}

export function Money({
  amountMinor,
  currency,
  tone = "auto",
  signDisplay = "auto",
  className,
}: MoneyProps) {
  const resolvedTone = resolveMoneyTone(amountMinor, tone)

  return (
    <span
      className={cn(
        "font-mono tabular-nums",
        toneClassName[resolvedTone],
        className
      )}
      data-tone={resolvedTone}
    >
      {formatMoney(amountMinor, currency, { signDisplay })}
    </span>
  )
}
