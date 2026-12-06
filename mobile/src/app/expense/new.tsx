import { Stack, useLocalSearchParams, useRouter } from "expo-router"
import { useMemo, useState } from "react"
import { ErrorNotice } from "@/components/error-notice"
import { toEditorCategories } from "@/components/expense-editor/category-picker"
import { ExpenseEditorForm } from "@/components/expense-editor/expense-editor-form"
import { LoadingScreen } from "@/components/skeleton"
import {
  useGetV1Categories,
  useGetV1ExpensesByExpenseId,
  useGetV1Groups,
  useGetV1Me,
} from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { todayISO } from "@/lib/date"
import { describeError } from "@/lib/errors"
import {
  createEditorState,
  expenseEditorReducer,
  groupDefaultSplit,
  stateFromExpense,
} from "@/lib/expense-editor-state"
import { DEFAULT_CURRENCY } from "@/lib/money"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"

const single = (value: string | string[] | undefined): string | null => {
  if (typeof value === "string") {
    return value === "" ? null : value
  }
  if (Array.isArray(value)) {
    return value[0] ?? null
  }
  return null
}

export default function NewExpenseScreen() {
  const router = useRouter()
  const params = useLocalSearchParams<{
    duplicateOf?: string
    friendId?: string
    groupId?: string
  }>()
  const groupId = single(params.groupId)
  const friendId = single(params.friendId)
  const duplicateOfId = single(params.duplicateOf)
  const [today] = useState(() => todayISO())

  const subscribed = useScreenSubscribed()
  const meQuery = useGetV1Me({ query: { subscribed } })
  const groupsQuery = useGetV1Groups(
    { include_archived: true },
    { query: { subscribed } }
  )
  const categoriesQuery = useGetV1Categories({ query: { subscribed } })
  const duplicateQuery = useGetV1ExpensesByExpenseId(duplicateOfId ?? "", {
    query: { enabled: duplicateOfId !== null, subscribed },
  })

  const meBody = successData(meQuery.data?.data)
  const categories = toEditorCategories(
    successData(categoriesQuery.data?.data)?.categories ?? null
  )
  const duplicate = successData(duplicateQuery.data?.data)
  const error = meQuery.error ?? groupsQuery.error ?? duplicateQuery.error
  const duplicateMissing =
    duplicateOfId !== null &&
    !duplicateQuery.isLoading &&
    duplicateQuery.error === null &&
    !duplicate

  const initialState = useMemo(() => {
    const body = successData(meQuery.data?.data)
    if (!body || groupsQuery.isLoading) {
      return null
    }
    if (duplicateOfId !== null) {
      const source = successData(duplicateQuery.data?.data)
      return source
        ? stateFromExpense(source, { date: today, mode: "duplicate" })
        : null
    }
    const groups = successData(groupsQuery.data?.data)?.groups ?? []

    const group = groupId
      ? groups.find((candidate) => candidate.id === groupId)
      : undefined
    const members = (group?.members ?? []).filter(
      (member) => !member.is_deleted
    )
    const seed = createEditorState({
      currency:
        group?.default_currency ?? body.default_currency ?? DEFAULT_CURRENCY,
      date: today,
      groupId: group?.id ?? groupId ?? undefined,
      meId: body.id,
      personIds: group
        ? members.map((member) => member.id)
        : friendId
          ? [friendId]
          : [],
    })
    if (!group) {
      return seed
    }

    const defaults = groupDefaultSplit(
      members.map((member) => ({
        personId: member.id,
        weight: member.default_weight ?? null,
      }))
    )
    return {
      ...expenseEditorReducer(seed, {
        method: defaults.method,
        type: "setSplitMethod",
        weights: defaults.weights,
      }),
      dirty: false,
    }
  }, [
    duplicateOfId,
    duplicateQuery.data,
    friendId,
    groupId,
    groupsQuery.data,
    groupsQuery.isLoading,
    meQuery.data,
    today,
  ])

  const me = meBody
    ? {
        email: meBody.email ?? null,
        id: meBody.id,
        isDeleted: meBody.is_deleted,
        isPlaceholder: meBody.is_placeholder,
        name: meBody.name,
      }
    : null

  const retry = () => {
    void Promise.all([
      meQuery.refetch(),
      groupsQuery.refetch(),
      duplicateQuery.refetch(),
    ])
  }

  return (
    <>
      <Stack.Screen
        options={{
          headerShown: false,
          title: duplicateOfId === null ? "Add expense" : "Duplicate expense",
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
      ) : duplicateMissing ? (
        <ErrorNotice
          message="That expense is not available any more."
          onRetry={retry}
        />
      ) : (
        <LoadingScreen />
      )}
    </>
  )
}
