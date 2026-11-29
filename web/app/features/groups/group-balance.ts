import {
  type ConvertedAmount,
  toConvertedAmount,
} from "~/features/conversion/conversion"
import type {
  GroupBalanceBody,
  GroupTotalBody,
  MoneyBody,
  Person,
} from "~/generated/api/model"

export type CurrencyTotal = {
  amountMinor: number
  currency: string
}

export type MemberBalanceLine = {
  balances: readonly MoneyBody[] | null
  person: Person
}

export const toCurrencyTotals = (
  balances: readonly MoneyBody[] | null | undefined
): CurrencyTotal[] =>
  (balances ?? [])
    .filter((balance) => balance.amount_minor !== 0)
    .map((balance) => ({
      amountMinor: balance.amount_minor,
      currency: balance.currency,
    }))
    .sort((left, right) => left.currency.localeCompare(right.currency))

export const memberNet = (
  members: readonly MemberBalanceLine[] | null | undefined,
  personId: string
): CurrencyTotal[] =>
  toCurrencyTotals(
    members?.find((member) => member.person.id === personId)?.balances
  )

export const myGroupNet = (
  groups:
    | readonly { balances: readonly MoneyBody[] | null; group_id: string }[]
    | null
    | undefined,
  groupId: string
): CurrencyTotal[] =>
  toCurrencyTotals(
    groups?.find((group) => group.group_id === groupId)?.balances
  )

export const myGroupConverted = (
  groups: readonly GroupBalanceBody[] | null | undefined,
  groupId: string
): ConvertedAmount | null =>
  toConvertedAmount(
    groups?.find((group) => group.group_id === groupId)?.converted
  )

export const spentByCurrency = (
  totals: readonly GroupTotalBody[] | null | undefined
): CurrencyTotal[] =>
  (totals ?? [])
    .filter((total) => total.spent_minor !== 0)
    .map((total) => ({
      amountMinor: total.spent_minor,
      currency: total.currency,
    }))
    .sort((left, right) => left.currency.localeCompare(right.currency))

export type DebtLine = {
  amountMinor: number
  currency: string
  from: Person
  to: Person
}

export const toDebtLines = (
  debts:
    | readonly {
        amount_minor: number
        currency: string
        from: Person
        to: Person
      }[]
    | null
    | undefined
): DebtLine[] =>
  (debts ?? []).map((debt) => ({
    amountMinor: debt.amount_minor,
    currency: debt.currency,
    from: debt.from,
    to: debt.to,
  }))

export const debtInvolving = (
  debts: readonly DebtLine[] | null | undefined,
  personId: string
): DebtLine[] =>
  (debts ?? []).filter(
    (debt) => debt.from.id === personId || debt.to.id === personId
  )

export const percentOf = (part: number, whole: number): number => {
  if (whole <= 0) {
    return 0
  }

  return Math.min(100, Math.max(0, (part / whole) * 100))
}
