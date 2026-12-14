type SimplifyDebt = {
  amount_minor: number
  currency: string
  from: { id: string }
  to: { id: string }
}

const debtKey = (debt: SimplifyDebt): string =>
  `${debt.from.id}\u0000${debt.to.id}\u0000${debt.currency}`

export const simplifyChangeCount = (
  current: readonly SimplifyDebt[] | null | undefined,
  other: readonly SimplifyDebt[] | null | undefined
): number => {
  const amounts = (debts: readonly SimplifyDebt[] | null | undefined) => {
    const byKey = new Map<string, number>()
    for (const debt of debts ?? []) {
      byKey.set(debtKey(debt), debt.amount_minor)
    }
    return byKey
  }

  const currentAmounts = amounts(current)
  const otherAmounts = amounts(other)
  let changed = 0
  for (const key of new Set([
    ...currentAmounts.keys(),
    ...otherAmounts.keys(),
  ])) {
    if (currentAmounts.get(key) !== otherAmounts.get(key)) {
      changed += 1
    }
  }
  return changed
}

export const simplifyChangeLine = (count: number): string => {
  if (count === 0) {
    return "No balances change."
  }
  if (count === 1) {
    return "Changes 1 balance."
  }
  return `Changes ${count} balances.`
}

export const simplifyToggleLabel = (simplified: boolean): string =>
  simplified ? "Keep every pair" : "Simplify debts"
