import { SAVED_EXPENSE_TOAST_MS } from "./expense-editor"

export type ExpenseHighlightKind = "edit" | "new"

export type ExpenseHighlight = {
  expenseId: string
  kind: ExpenseHighlightKind
}

export const EXPENSE_HIGHLIGHT_MS = SAVED_EXPENSE_TOAST_MS

let current: ExpenseHighlight | null = null
let timer: ReturnType<typeof setTimeout> | null = null
const listeners = new Set<() => void>()

const notify = (): void => {
  for (const listener of listeners) {
    listener()
  }
}

export const getExpenseHighlight = (): ExpenseHighlight | null => current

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
