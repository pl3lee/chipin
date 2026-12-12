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
import type { Input } from "~/generated/api/model"
import { successData } from "~/lib/api-response"

import { errorField } from "./editor-errors"
import {
  type ExpenseEditorAction,
  type ExpenseEditorState,
  editorTotalMinor,
  type FieldError,
  nextExpenseState,
  validateForSave,
} from "./editor-state"

export type SaveMode = "another" | "close"

export type UseExpenseSaveOptions = {
  dispatch: Dispatch<ExpenseEditorAction>
  input: Input
  meId: string
  onAddAnother: () => void
  onClose: () => void
  state: ExpenseEditorState
  today: string
}

export type UseExpenseSaveResult = {
  save: (mode: SaveMode) => Promise<void>
  saveError: FieldError | null
  saving: boolean
}

export function useExpenseSave({
  dispatch,
  input,
  meId,
  onAddAnother,
  onClose,
  state,
  today,
}: UseExpenseSaveOptions): UseExpenseSaveResult {
  const queryClient = useQueryClient()
  const createExpense = usePostV1Expenses()
  const updateExpense = usePutV1ExpensesByExpenseId()
  const uploadReceipt = usePutV1ExpensesByExpenseIdReceipt()
  const deleteReceipt = useDeleteV1ExpensesByExpenseIdReceipt()
  const [saveError, setSaveError] = useState<FieldError | null>(null)
  const [saving, setSaving] = useState(false)

  const save = async (mode: SaveMode) => {
    const total = editorTotalMinor(state)
    const localError = validateForSave(state, total)
    if (localError) {
      setSaveError(localError)
      return
    }

    setSaveError(null)
    setSaving(true)
    try {
      const response = state.expenseId
        ? await updateExpense.mutateAsync({
            data: input,
            expenseId: state.expenseId,
          })
        : await createExpense.mutateAsync({ data: input })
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
          state: nextExpenseState(state, { date: today, meId }),
        })
        setSaveError(null)
        onAddAnother()
      } else {
        onClose()
      }
    } catch (error) {
      setSaveError(errorField(error))
    } finally {
      setSaving(false)
    }
  }

  return { save, saveError, saving }
}
