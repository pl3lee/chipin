import {
  buildExpenseInput,
  type ExpenseEditorAction,
  type ExpenseEditorState,
  type FieldError,
  nextExpenseState,
  validateExpenseEditor,
} from "@chipin/core/expense-editor"
import { useQueryClient } from "@tanstack/react-query"
import { type Dispatch, useState } from "react"
import { toast } from "sonner"
import { errorMessage } from "~/features/shell/error-message"
import {
  useDeleteV1ExpensesByExpenseIdReceipt,
  usePostV1Expenses,
  usePutV1ExpensesByExpenseId,
  usePutV1ExpensesByExpenseIdReceipt,
} from "~/generated/api/client"
import { successData } from "~/lib/api-response"
import { errorField } from "./editor-errors"

export type SaveMode = "another" | "close"

export type UseExpenseSaveOptions = {
  dispatch: Dispatch<ExpenseEditorAction<File>>
  meId: string
  onAddAnother: () => void
  onSaved: (expenseId: string) => void
  state: ExpenseEditorState<File>
  today: string
  members?: readonly { id: string; weight: number | null }[]
}

export type UseExpenseSaveResult = {
  save: (mode: SaveMode) => Promise<void>
  saveError: FieldError | null
  saving: boolean
}

export function useExpenseSave({
  dispatch,
  meId,
  onAddAnother,
  onSaved,
  state,
  today,
  members,
}: UseExpenseSaveOptions): UseExpenseSaveResult {
  const queryClient = useQueryClient()
  const createExpense = usePostV1Expenses()
  const updateExpense = usePutV1ExpensesByExpenseId()
  const uploadReceipt = usePutV1ExpensesByExpenseIdReceipt()
  const deleteReceipt = useDeleteV1ExpensesByExpenseIdReceipt()
  const [failedSave, setFailedSave] = useState<{
    draft: typeof state
    error: FieldError
  } | null>(null)
  const saveError = failedSave?.draft === state ? failedSave.error : null
  const [saving, setSaving] = useState(false)

  const save = async (mode: SaveMode) => {
    const localError = validateExpenseEditor(state)
    if (localError) {
      setFailedSave({ draft: state, error: localError })
      return
    }

    setFailedSave(null)
    setSaving(true)
    const data = buildExpenseInput(state)
    try {
      const response = state.expenseId
        ? await updateExpense.mutateAsync({
            data,
            expenseId: state.expenseId,
          })
        : await createExpense.mutateAsync({ data })
      const saved = successData(response.data)
      if (!saved) {
        throw new Error("ChipIn couldn't save that expense.")
      }

      if (state.receipt) {
        try {
          await uploadReceipt.mutateAsync({
            data: { file: state.receipt },
            expenseId: saved.id,
          })
        } catch (error) {
          toast.error(
            `Expense saved, but the receipt didn't upload: ${errorMessage(error)}`
          )
        }
      } else if (state.removeReceipt && state.expenseId) {
        try {
          await deleteReceipt.mutateAsync({ expenseId: saved.id })
        } catch (error) {
          toast.error(
            `Expense saved, but the receipt wasn't removed: ${errorMessage(error)}`
          )
        }
      }

      void queryClient.invalidateQueries()
      toast.success(
        state.expenseId
          ? "Expense updated"
          : saved.kind === "payment"
            ? "Payment recorded"
            : "Expense added"
      )

      if (mode === "another") {
        dispatch({
          type: "load",
          state: nextExpenseState(state, { date: today, meId, members }),
        })
        onAddAnother()
      } else {
        onSaved(saved.id)
      }
    } catch (error) {
      setFailedSave({ draft: state, error: errorField(error) })
    } finally {
      setSaving(false)
    }
  }

  return { save, saveError, saving }
}
