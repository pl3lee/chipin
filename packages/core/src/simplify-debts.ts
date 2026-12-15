type SimplifyDebt = {
  amount_minor: number
  currency: string
  from: { id: string }
  to: { id: string }
}

const debtPair = (debt: SimplifyDebt) => {
  const first = debt.from.id <= debt.to.id ? debt.from.id : debt.to.id
  const second = debt.from.id <= debt.to.id ? debt.to.id : debt.from.id
  return {
    amount: debt.from.id === first ? debt.amount_minor : -debt.amount_minor,
    key:
      first +
      String.fromCharCode(0) +
      second +
      String.fromCharCode(0) +
      debt.currency,
  }
}

export const simplifyChangeCount = (
  current: readonly SimplifyDebt[] | null | undefined,
  other: readonly SimplifyDebt[] | null | undefined
): number => {
  const amounts = (debts: readonly SimplifyDebt[] | null | undefined) => {
    const byKey = new Map<string, number>()
    for (const debt of debts ?? []) {
      const pair = debtPair(debt)
      byKey.set(pair.key, pair.amount)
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
