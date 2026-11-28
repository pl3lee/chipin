import { Stack, useLocalSearchParams, useRouter } from "expo-router"
import { useMemo } from "react"
import { ErrorNotice } from "@/components/error-notice"
import { toEditorCategories } from "@/components/expense-editor/category-picker"
import { ExpenseEditorForm } from "@/components/expense-editor/expense-editor-form"
import { LoadingScreen } from "@/components/skeleton"
import {
  useGetV1Categories,
  useGetV1ExpensesByExpenseId,
  useGetV1Me,
} from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { describeError } from "@/lib/errors"
import { stateFromExpense } from "@/lib/expense-editor-state"

export default function EditExpenseScreen() {
  const router = useRouter()
  const params = useLocalSearchParams<{ id: string }>()
  const expenseId = typeof params.id === "string" ? params.id : ""

  const meQuery = useGetV1Me()
  const categoriesQuery = useGetV1Categories()
  const expenseQuery = useGetV1ExpensesByExpenseId(expenseId)

  const meBody = successData(meQuery.data?.data)
  const categories = toEditorCategories(
    successData(categoriesQuery.data?.data)?.categories ?? null
  )

  const initialState = useMemo(() => {
    if (expenseQuery.isLoading) {
      return null
    }
    const expense = successData(expenseQuery.data?.data)
    return expense ? stateFromExpense(expense, { mode: "edit" }) : null
  }, [expenseQuery.data, expenseQuery.isLoading])

  const me = meBody
    ? {
        email: meBody.email ?? null,
        id: meBody.id,
        isPlaceholder: meBody.is_placeholder,
        name: meBody.name,
      }
    : null

  const error = meQuery.error ?? expenseQuery.error
  const retry = () => {
    void Promise.all([meQuery.refetch(), expenseQuery.refetch()])
  }

  return (
    <>
      <Stack.Screen
        options={{
          gestureEnabled: false,
          headerShown: false,
          presentation: "modal",
          title: "Edit expense",
        }}
      />
      {me && initialState ? (
        <ExpenseEditorForm
          categories={categories}
          initialState={initialState}
          me={me}
          onClose={() => router.back()}
        />
      ) : error ? (
        <ErrorNotice message={describeError(error)} onRetry={retry} />
      ) : (
        <LoadingScreen />
      )}
    </>
  )
}
