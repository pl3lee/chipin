import {
  buildExpenseInput,
  type ExpenseEditorAction,
  type ExpenseEditorState,
  type FieldError,
  nextExpenseState,
  type SavedExpenseNotice,
  type SavedExpenseUndo,
  savedExpenseText,
  savedExpenseUndo,
  UNDO_CONFLICT_MESSAGE,
  validateExpenseEditor,
} from "@chipin/core/expense-editor"
import { setExpenseHighlight } from "@chipin/core/expense-highlight"
import type { Expense } from "@chipin/core/generated/model"
import { type QueryClient, useQueryClient } from "@tanstack/react-query"
import { type Dispatch, useEffect, useRef, useState } from "react"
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
import { showExpenseSaveToast } from "./expense-save-toast"

export type SaveMode = "another" | "close"

export type { SavedExpenseNotice }

export type UseExpenseSaveOptions = {
  /** A person being created now, read at submit time rather than at render. */
  addingPerson?: { current: boolean }
  dispatch: Dispatch<ExpenseEditorAction<File>>
  meId: string
  onAddAnother: (notice: SavedExpenseNotice) => void
  onClose: () => void
  previousExpense: Expense | null
  state: ExpenseEditorState<File>
  members?: readonly { id: string; weight: number | null }[]
}

export type UseExpenseSaveResult = {
  save: (mode: SaveMode) => Promise<void>
  saveError: FieldError | null
  saving: boolean
}

export const runExpenseUndo = async (
  queryClient: QueryClient,
  expenseId: string,
  plan: SavedExpenseUndo
): Promise<boolean> => {
  try {
    if (plan.kind === "restore") {
      await putV1ExpensesByExpenseId(expenseId, {
        ...plan.input,
        expected_updated_at: plan.expectedUpdatedAt,
      })
    } else {
      await deleteV1ExpensesByExpenseId(expenseId)
    }
    void queryClient.invalidateQueries()
    toast.success("Undone.")
    return true
  } catch (error) {
    toast.error(
      error instanceof ApiError && error.status === 409
        ? UNDO_CONFLICT_MESSAGE
        : errorMessage(error)
    )
    return false
  }
}

/**
 * The editor freezes its draft while it saves, so the submitted state is the
 * state that lands. A save that finishes after the editor closed still confirms
 * itself through the global toast, and never closes or resets a newer editor.
 */
export function useExpenseSave({
  addingPerson,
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
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true

    return () => {
      mountedRef.current = false
    }
  }, [])

  const save = async (mode: SaveMode): Promise<void> => {
    if (savingRef.current || addingPerson?.current === true) {
      return
    }
    const localError = validateExpenseEditor(state)
    if (localError) {
      dispatch({ type: "setSubmitError", error: localError })
      return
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
      const text = savedExpenseText(
        notice.kind,
        saved.description,
        saved.total_minor,
        saved.currency
      )
      const undoPlan = savedExpenseUndo(editing ? previousExpense : null, saved)
      const view = () => {
        const params = new URLSearchParams(location.search)
        params.set("expense", saved.id)
        void navigate(`${location.pathname}?${params.toString()}`, {
          preventScrollReset: true,
        })
      }

      if (mode === "another" && mountedRef.current) {
        dispatch({
          type: "load",
          state: nextExpenseState(state, { date: state.date, meId, members }),
        })
        onAddAnother(notice)
        return
      }
      setExpenseHighlight({
        expenseId: saved.id,
        kind: editing ? "edit" : "new",
      })
      if (mountedRef.current) {
        onClose()
      }
      if (state.mode === "duplicate" && mountedRef.current) {
        view()
      }
      showExpenseSaveToast({
        onUndo: () => void runExpenseUndo(queryClient, saved.id, undoPlan),
        onView: view,
        text,
      })
    } catch (error) {
      const field = errorField(error)
      if (mountedRef.current) {
        dispatch({ type: "setSubmitError", error: field })
      } else {
        toast.error(field.message)
      }
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  return { save, saveError: state.submitError, saving }
}
