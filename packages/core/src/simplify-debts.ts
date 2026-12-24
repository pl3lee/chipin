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
    return "No suggested payments change."
  }
  if (count === 1) {
    return "Changes 1 suggested payment."
  }
  return `Changes ${count} suggested payments.`
}

export const simplifyToggleLabel = (simplified: boolean): string =>
  simplified ? "Keep every pair" : "Simplify debts"

export type SimplifyPreview<D extends SimplifyDebt> =
  | { state: "loading" }
  | { retry: () => void; retrying: boolean; state: "failed" }
  | { count: number; debts: readonly D[]; state: "ready"; targetMode: boolean }

type SimplifyBalances<D extends SimplifyDebt> = {
  debts?: readonly D[] | null
  simplified: boolean
}

export type SimplifyRead<D extends SimplifyDebt> = {
  balances: SimplifyBalances<D> | null
  failed: boolean
  fetching: boolean
  pending: boolean
  retry: () => void
}

export function simplifyPreview<D extends SimplifyDebt>(input: {
  alternate: SimplifyRead<D>
  current: SimplifyRead<D>
  savedMode: boolean
}): SimplifyPreview<D> {
  const { alternate, current } = input
  const currentData = current.balances
  const alternateData = alternate.balances
  const currentMismatch =
    currentData !== null && currentData.simplified !== input.savedMode
  const alternateMismatch =
    alternateData !== null && alternateData.simplified !== !input.savedMode
  const retryReads: SimplifyRead<D>[] = []
  if (
    current.failed ||
    (currentData === null && !current.pending) ||
    (currentMismatch && !current.fetching)
  ) {
    retryReads.push(current)
  }
  if (
    alternate.failed ||
    (alternateData === null && !alternate.pending) ||
    (alternateMismatch && !alternate.fetching)
  ) {
    retryReads.push(alternate)
  }
  if (retryReads.length > 0) {
    return {
      retry: () => {
        for (const read of retryReads) {
          read.retry()
        }
      },
      retrying: retryReads.some((read) => read.fetching),
      state: "failed",
    }
  }
  if (
    current.pending ||
    alternate.pending ||
    currentMismatch ||
    alternateMismatch
  ) {
    return { state: "loading" }
  }
  if (currentData === null || alternateData === null) {
    return { state: "loading" }
  }
  const debts = alternateData.debts ?? []
  return {
    count: simplifyChangeCount(currentData.debts ?? [], debts),
    debts,
    state: "ready",
    targetMode: !input.savedMode,
  }
}
