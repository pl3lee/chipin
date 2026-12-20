import type { ConvertedAmount } from "./conversion"
import {
  BALANCE_MIXED,
  BALANCE_SETTLED,
  BALANCE_STATUS_YOU_OWE,
  type FriendSectionDirection,
  partitionOriginalBalances,
} from "./friend"
import { normalizeCurrency } from "./money"

export type CompactBalanceAmount = {
  amountMinor: number
  currency: string
}

export type CompactBalanceDirection = FriendSectionDirection

export type CompactBalance = {
  direction: CompactBalanceDirection
  owed: CompactBalanceAmount[]
  owe: CompactBalanceAmount[]
  estimate: ConvertedAmount | null
}

export type HomeBalanceDirection = Exclude<CompactBalanceDirection, "settled">

export type HomeBalanceSection<Person> = {
  direction: HomeBalanceDirection
  people: Person[]
}

const partitionAmounts = <Balance extends { amountMinor: number }>(
  balances: readonly Balance[]
): { owed: Balance[]; owe: Balance[] } => {
  const groups = partitionOriginalBalances(
    balances.map((balance) => ({
      amount_minor: balance.amountMinor,
      balance,
    }))
  )
  const owed = groups.find((group) => group.direction === "owed")
  const owe = groups.find((group) => group.direction === "owe")
  return {
    owed: owed?.balances.map((entry) => entry.balance) ?? [],
    owe: owe?.balances.map((entry) => entry.balance) ?? [],
  }
}

export const compactBalance = (
  balances: readonly CompactBalanceAmount[],
  converted: ConvertedAmount | null
): CompactBalance => {
  const { owed, owe } = partitionAmounts(balances)
  const direction: CompactBalanceDirection =
    owed.length > 0 && owe.length > 0
      ? "mixed"
      : owed.length > 0
        ? "owed"
        : owe.length > 0
          ? "owe"
          : "settled"
  const originalCount = owed.length + owe.length
  const single = owed[0] ?? owe[0]
  const redundantEstimate =
    originalCount === 0 ||
    (originalCount === 1 &&
      converted !== null &&
      single !== undefined &&
      normalizeCurrency(single.currency) ===
        normalizeCurrency(converted.currency))

  return {
    direction,
    owed,
    owe,
    estimate: redundantEstimate ? null : converted,
  }
}

export const commonRatesDate = (
  estimates: readonly (ConvertedAmount | null | undefined)[]
): string | null => {
  const counts = new Map<string, number>()
  for (const estimate of estimates) {
    const date = estimate?.ratesDate.trim()
    if (date) {
      counts.set(date, (counts.get(date) ?? 0) + 1)
    }
  }
  let shared: string | null = null
  let highest = 0
  let tied = false
  for (const [date, count] of counts) {
    if (count > highest) {
      shared = date
      highest = count
      tied = false
    } else if (count === highest) {
      tied = true
    }
  }
  return tied ? null : shared
}

export const compactSectionTitle = (
  direction: CompactBalanceDirection
): string => {
  if (direction === "owed") {
    return "They owe you"
  }
  if (direction === "owe") {
    return BALANCE_STATUS_YOU_OWE
  }
  if (direction === "mixed") {
    return BALANCE_MIXED
  }
  return BALANCE_SETTLED
}

export const homeBalanceSections = <
  Person extends { balances: readonly CompactBalanceAmount[] },
>(
  people: readonly Person[]
): HomeBalanceSection<Person>[] => {
  const sections: Record<HomeBalanceDirection, Person[]> = {
    mixed: [],
    owed: [],
    owe: [],
  }
  for (const person of people) {
    const { direction } = compactBalance(person.balances, null)
    if (direction !== "settled") {
      sections[direction].push(person)
    }
  }
  const order: readonly HomeBalanceDirection[] = ["mixed", "owed", "owe"]
  return order.flatMap((direction) =>
    sections[direction].length > 0
      ? [{ direction, people: sections[direction] }]
      : []
  )
}
