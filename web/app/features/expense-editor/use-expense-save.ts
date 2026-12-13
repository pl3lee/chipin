import {
  buildExpenseInput,
  type ExpenseEditorAction,
  type ExpenseEditorState,
  type FieldError,
  nextExpenseState,
  SAVED_EXPENSE_TOAST_MS,
  type SavedExpenseNotice,
  savedExpenseMessage,
  savedExpenseUndo,
  validateExpenseEditor,
} from "@chipin/core/expense-editor"
import { setExpenseHighlight } from "@chipin/core/expense-highlight"
import type { Expense } from "@chipin/core/generated/model"
import { useQueryClient } from "@tanstack/react-query"
import { type Dispatch, useRef, useState } from "react"
import { useLocation, useNavigate } from "react-router"
import { toast } from "sonner"
import { errorMessage } from "~/features/shell/error-message"
import {
  deleteV1ExpensesByExpenseId,
  putV1ExpensesByExpenseId,
  useDeleteV1ExpensesByExpenseIdReceipt,
  usePostV1Expenses,
  usePutV1ExpensesByExpenseId,
  usePutV1ExpensesByExpenseIdReceipt,
} from "~/generated/api/client"
import { successData } from "~/lib/api-response"
import { ApiError } from "~/lib/orval-fetch"
import { errorField } from "./editor-errors"

export type SaveMode = "another" | "close"

export type { SavedExpenseNotice }

export type UseExpenseSaveOptions = {
  dispatch: Dispatch<ExpenseEditorAction<File>>
  meId: string
  onAddAnother: (notice: SavedExpenseNotice) => void
  onClose: () => void
  previousExpense: Expense | null
  state: ExpenseEditorState<File>
  members?: readonly { id: string; weight: number | null }[]
}

export type UseExpenseSaveResult = {
  save: (mode: SaveMode) => Promise<FieldError | null>
  saveError: FieldError | null
  saving: boolean
}

const undoConflictMessage =
  "Couldn't undo: this expense changed after you saved it."

export function useExpenseSave({
  dispatch,
  meId,
  onAddAnother,
  onClose,
  previousExpense,
  state,
  members,
}: UseExpenseSaveOptions): UseExpenseSaveResult {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const location = useLocation()
  const createExpense = usePostV1Expenses()
  const updateExpense = usePutV1ExpensesByExpenseId()
  const uploadReceipt = usePutV1ExpensesByExpenseIdReceipt()
  const deleteReceipt = useDeleteV1ExpensesByExpenseIdReceipt()
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)

  const fail = (error: FieldError): FieldError => {
    dispatch({ type: "setServerError", error })
    return error
  }

  const save = async (mode: SaveMode): Promise<FieldError | null> => {
    if (savingRef.current) {
      return null
    }
    const localError = validateExpenseEditor(state)
    if (localError) {
      return fail(localError)
    }

    savingRef.current = true
    setSaving(true)
    const editing = state.expenseId !== null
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
      const notice: SavedExpenseNotice = {
        amountMinor: saved.total_minor,
        currency: saved.currency,
        description: saved.description,
        expenseId: saved.id,
        kind: editing ? "saved" : "added",
      }
      const message = savedExpenseMessage(
        notice.kind,
        saved.description,
        saved.total_minor,
        saved.currency
      )
      const undoPlan = savedExpenseUndo(editing ? previousExpense : null, saved)

      const undo = async () => {
        try {
          if (undoPlan.kind === "restore") {
            await putV1ExpensesByExpenseId(saved.id, {
              ...undoPlan.input,
              expected_updated_at: undoPlan.expectedUpdatedAt,
            })
          } else {
            await deleteV1ExpensesByExpenseId(saved.id)
          }
          void queryClient.invalidateQueries()
          toast.success("Undone.")
        } catch (error) {
          toast.error(
            error instanceof ApiError && error.status === 409
              ? undoConflictMessage
              : errorMessage(error)
          )
        }
      }
      const view = () => {
        const params = new URLSearchParams(location.search)
        params.set("expense", saved.id)
        void navigate(`${location.pathname}?${params.toString()}`, {
          preventScrollReset: true,
        })
      }

      if (mode === "another") {
        dispatch({
          type: "load",
          state: nextExpenseState(state, { date: state.date, meId, members }),
        })
        onAddAnother(notice)
      } else {
        setExpenseHighlight({
          expenseId: saved.id,
          kind: editing ? "edit" : "new",
        })
        onClose()
        toast.success(message, {
          action: { label: "Undo", onClick: () => void undo() },
          cancel: { label: "View", onClick: view },
          duration: SAVED_EXPENSE_TOAST_MS,
        })
      }
      return null
    } catch (error) {
      return fail(errorField(error))
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  return { save, saveError: state.serverError, saving }
}
