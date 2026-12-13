import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useState,
} from "react"

import { ExpenseEditorDialog } from "./expense-editor-dialog"

export type ExpenseEditorOpenOptions = {
  groupId?: string
  personIds?: string[]
  expenseId?: string
  duplicateOfId?: string
}

type ExpenseEditorRequest = {
  key: number
  options: ExpenseEditorOpenOptions
}

type ExpenseEditorContextValue = {
  open: (options?: ExpenseEditorOpenOptions) => void
  openExpenseEditor: (options?: ExpenseEditorOpenOptions) => void
}

const ExpenseEditorContext = createContext<ExpenseEditorContextValue | null>(
  null
)

export function useExpenseEditor() {
  const context = useContext(ExpenseEditorContext)

  if (!context) {
    throw new Error(
      "useExpenseEditor must be used inside ExpenseEditorProvider"
    )
  }

  return context
}

export function useOptionalExpenseEditor() {
  return useContext(ExpenseEditorContext)
}

export function ExpenseEditorProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<ExpenseEditorRequest | null>(null)

  const open = useCallback((options?: ExpenseEditorOpenOptions) => {
    setRequest((current) => ({
      key: (current?.key ?? 0) + 1,
      options: options ?? {},
    }))
  }, [])

  // Only the request that is still open may be closed: a save that finishes
  // after its editor was replaced must not close the newer one.
  const close = useCallback((key: number) => {
    setRequest((current) =>
      current !== null && current.key === key ? null : current
    )
  }, [])

  const value = useMemo<ExpenseEditorContextValue>(
    () => ({ open, openExpenseEditor: open }),
    [open]
  )
  const requestKey = request?.key ?? 0

  return (
    <ExpenseEditorContext.Provider value={value}>
      {children}
      <ExpenseEditorDialog
        key={request?.key ?? "closed"}
        onClose={() => close(requestKey)}
        open={request !== null}
        options={request?.options ?? {}}
      />
    </ExpenseEditorContext.Provider>
  )
}
