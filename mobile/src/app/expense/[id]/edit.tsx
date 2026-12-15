import {
  RECURRING_EDITOR_TITLE,
  stateFromExpense,
} from "@chipin/core/expense-editor"
import { expensePeople } from "@chipin/core/person"
import { Stack, useLocalSearchParams, useRouter } from "expo-router"
import { useMemo } from "react"
import { toEditorCategories } from "@/components/expense-editor/category-picker"
import { ExpenseEditorForm } from "@/components/expense-editor/expense-editor-form"
import { ExpenseEditorSkeleton } from "@/components/expense-editor/expense-editor-skeleton"
import { EditorLoadFailure } from "@/components/expense-editor/load-failure"
import type { EditorReceipt } from "@/components/expense-editor/receipt-field"
import {
  useGetV1Categories,
  useGetV1ExpensesByExpenseId,
  useGetV1Me,
} from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"

export default function EditExpenseScreen() {
  const router = useRouter()
  const params = useLocalSearchParams<{ id: string; recurring?: string }>()
  const expenseId = typeof params.id === "string" ? params.id : ""
  const title =
    params.recurring === "1" ? RECURRING_EDITOR_TITLE : "Edit expense"

  const subscribed = useScreenSubscribed()
  const meQuery = useGetV1Me({ query: { subscribed } })
  const categoriesQuery = useGetV1Categories({ query: { subscribed } })
  const expenseQuery = useGetV1ExpensesByExpenseId(expenseId, {
    query: { subscribed },
  })

  const meBody = successData(meQuery.data?.data)
  const categories = toEditorCategories(
    successData(categoriesQuery.data?.data)?.categories ?? null
  )

  const expense = successData(expenseQuery.data?.data)
  const initialState = useMemo(() => {
    if (expenseQuery.isLoading) {
      return null
    }
    return expense
      ? stateFromExpense<EditorReceipt>(expense, { mode: "edit" })
      : null
  }, [expense, expenseQuery.isLoading])

  const me = meBody
    ? {
        email: meBody.email ?? null,
        id: meBody.id,
        isDeleted: meBody.is_deleted,
        isPlaceholder: meBody.is_placeholder,
        name: meBody.name,
      }
    : null

  const error = meQuery.error ?? expenseQuery.error
  const expenseMissing =
    !expenseQuery.isLoading && expenseQuery.error === null && !expense
  const retry = () => {
    void Promise.all([meQuery.refetch(), expenseQuery.refetch()])
  }

  return (
    <>
      <Stack.Screen
        options={{
          headerShown: false,
          title,
        }}
      />
      {me && initialState ? (
        <ExpenseEditorForm
          categories={categories}
          initialState={initialState}
          me={me}
          onClose={() => router.back()}
          previousExpense={expense ?? null}
          seedPeople={expense ? expensePeople(expense) : []}
          title={title}
        />
      ) : error ? (
        <EditorLoadFailure
          message="Couldn't load this expense."
          onCancel={() => router.back()}
          onRetry={retry}
          title={title}
        />
      ) : expenseMissing ? (
        <EditorLoadFailure
          message="That expense is not available any more."
          onCancel={() => router.back()}
          onRetry={retry}
          title={title}
        />
      ) : (
        <ExpenseEditorSkeleton
          mode="edit"
          onCancel={() => router.back()}
          title={title}
        />
      )}
    </>
  )
}
