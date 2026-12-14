import {
  type ExpenseHighlight,
  getExpenseHighlight,
  subscribeExpenseHighlight,
} from "@chipin/core/expense-highlight"
import { useSyncExternalStore } from "react"

const getServerHighlight = (): ExpenseHighlight | null => null

export function useExpenseHighlight(): ExpenseHighlight | null {
  return useSyncExternalStore(
    subscribeExpenseHighlight,
    getExpenseHighlight,
    getServerHighlight
  )
}
