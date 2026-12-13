export type ExpenseHighlightKind = "edit" | "new"

export type ExpenseHighlight = {
  expenseId: string
  kind: ExpenseHighlightKind
}

export const EXPENSE_HIGHLIGHT_MS = 5000

let current: ExpenseHighlight | null = null
let timer: ReturnType<typeof setTimeout> | null = null
const listeners = new Set<() => void>()

const notify = (): void => {
  for (const listener of listeners) {
    listener()
  }
}

export const getExpenseHighlight = (): ExpenseHighlight | null => current

export const expenseHighlightFor = (
  expenseId: string
): ExpenseHighlightKind | null =>
  current?.expenseId === expenseId ? current.kind : null

export const subscribeExpenseHighlight = (
  listener: () => void
): (() => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export const clearExpenseHighlight = (): void => {
  if (timer !== null) {
    clearTimeout(timer)
    timer = null
  }
  if (current !== null) {
    current = null
    notify()
  }
}

export const setExpenseHighlight = (highlight: ExpenseHighlight): void => {
  if (timer !== null) {
    clearTimeout(timer)
  }
  current = highlight
  notify()
  timer = setTimeout(() => {
    timer = null
    current = null
    notify()
  }, EXPENSE_HIGHLIGHT_MS)
}
