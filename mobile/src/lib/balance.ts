import { BALANCE_YOU_ARE_SETTLED_UP } from "@chipin/core/friend"
import type { MoneyBody } from "@chipin/core/generated/model"

export type CurrencyAmount = {
  amountMinor: number
  currency: string
}

export const outstandingBalances = (
  balances: readonly MoneyBody[] | null | undefined
): CurrencyAmount[] =>
  (balances ?? [])
    .filter((balance) => balance.amount_minor !== 0)
    .map((balance) => ({
      amountMinor: balance.amount_minor,
      currency: balance.currency,
    }))
    .sort((left, right) => left.currency.localeCompare(right.currency))

export const netSentence = (netMinor: number): string => {
  if (netMinor > 0) {
    return "You are owed"
  }
  if (netMinor < 0) {
    return "You owe"
  }
  return BALANCE_YOU_ARE_SETTLED_UP
}
