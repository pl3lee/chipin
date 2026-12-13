import {
  buildExpenseInput,
  type ExpenseEditorAction,
  type ExpenseEditorState,
  type FieldError,
  nextExpenseState,
  SAVED_EXPENSE_TOAST_MS,
  type SavedExpenseKind,
  savedExpenseMessage,
  validateExpenseEditor,
} from "@chipin/core/expense-editor"
import { setExpenseHighlight } from "@chipin/core/expense-highlight"
import { useQueryClient } from "@tanstack/react-query"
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
import { errorField } from "./editor-errors"

export type SaveMode = "another" | "close"

export type SavedExpenseNotice = {
  amountMinor: number
  currency: string
  description: string
  expenseId: string
  kind: SavedExpenseKind
}

export type UseExpenseSaveOptions = {
  dispatch: Dispatch<ExpenseEditorAction<File>>
  meId: string
  onAddAnother: (notice: SavedExpenseNotice) => void
  onClose: () => void
  previousState?: ExpenseEditorState<File>
  state: ExpenseEditorState<File>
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
  onClose,
  previousState,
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
  const [saveError, setSaveError] = useState<FieldError | null>(null)
  const [saving, setSaving] = useState(false)
  const previousDraftKey = useRef(
    JSON.stringify({ ...state, activePanel: null })
  )

  useEffect(() => {
    const draftKey = JSON.stringify({ ...state, activePanel: null })
    if (previousDraftKey.current !== draftKey) {
      previousDraftKey.current = draftKey
      setSaveError(null)
    }
  }, [state])

  const save = async (mode: SaveMode) => {
    const localError = validateExpenseEditor(state)
    if (localError) {
      setSaveError(localError)
      return
    }

    setSaveError(null)
    setSaving(true)
    const editing = state.expenseId !== null
    const kind: SavedExpenseKind = editing ? "saved" : "added"
    const previousInput =
      editing && previousState ? buildExpenseInput(previousState) : null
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

      await queryClient.invalidateQueries()
      const notice: SavedExpenseNotice = {
        amountMinor: saved.total_minor,
        currency: saved.currency,
        description: saved.description,
        expenseId: saved.id,
        kind,
      }
      const message = savedExpenseMessage(
        kind,
        saved.description,
        saved.total_minor,
        saved.currency
      )

      const undo = async () => {
        try {
          if (previousInput) {
            await putV1ExpensesByExpenseId(saved.id, previousInput)
          } else {
            await deleteV1ExpensesByExpenseId(saved.id)
          }
          await queryClient.invalidateQueries()
          toast.success("Undone.")
        } catch (error) {
          toast.error(errorMessage(error))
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
        setSaveError(null)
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
    } catch (error) {
      setSaveError(errorField(error))
    } finally {
      setSaving(false)
    }
  }

  return { save, saveError, saving }
}
