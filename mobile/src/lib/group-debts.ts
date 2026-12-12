import type { DebtBody, Person } from "@chipin/core/generated/model"

export type GroupDebt = {
  amountMinor: number
  currency: string
  from: Person
  to: Person
}

export const groupDebts = (
  debts: readonly DebtBody[] | null | undefined
): GroupDebt[] =>
  (debts ?? []).map((debt) => ({
    amountMinor: debt.amount_minor,
    currency: debt.currency,
    from: debt.from,
    to: debt.to,
  }))

export const debtInvolving = (
  debts: readonly GroupDebt[] | null | undefined,
  personId: string
): GroupDebt[] =>
  (debts ?? []).filter(
    (debt) => debt.from.id === personId || debt.to.id === personId
  )

export const percentOf = (part: number, whole: number): number => {
  if (whole <= 0) {
    return 0
  }

  return Math.min(100, Math.max(0, (part / whole) * 100))
}
