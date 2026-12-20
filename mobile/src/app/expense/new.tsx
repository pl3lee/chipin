import { todayISO } from "@chipin/core/date"
import {
  type ExpenseEditorState,
  initialState,
} from "@chipin/core/expense-editor"
import { DEFAULT_CURRENCY } from "@chipin/core/money"
import { useQueryClient } from "@tanstack/react-query"
import { Stack, useLocalSearchParams, useRouter } from "expo-router"
import { useEffect, useMemo, useState } from "react"
import { toEditorCategories } from "@/components/expense-editor/category-picker"
import { ExpenseEditorForm } from "@/components/expense-editor/expense-editor-form"
import { ExpenseEditorSkeleton } from "@/components/expense-editor/expense-editor-skeleton"
import { EditorLoadFailure } from "@/components/expense-editor/load-failure"
import type { EditorReceipt } from "@/components/expense-editor/receipt-field"
import {
  getGetV1GroupsQueryKey,
  getGetV1MeQueryKey,
  useGetV1Categories,
  useGetV1ExpensesByExpenseId,
  useGetV1Groups,
  useGetV1Me,
} from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { seedReady } from "@/lib/editor-seed"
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

  const queryClient = useQueryClient()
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

  const seedState = useMemo(() => {
    const body = successData(meQuery.data?.data)
    const sourcesReady =
      seedReady(
        queryClient.getQueryState(getGetV1MeQueryKey()),
        meQuery.isFetching
      ) &&
      seedReady(
        queryClient.getQueryState(
          getGetV1GroupsQueryKey({ include_archived: true })
        ),
        groupsQuery.isFetching
      )
    if (!sourcesReady || !body || groupsQuery.isLoading) {
      return null
    }
    const groupsBody = successData(groupsQuery.data?.data)
    if (groupId !== null && groupsQuery.error !== null && !groupsBody) {
      return null
    }
    const groups = groupsBody?.groups ?? []
    return initialState<EditorReceipt>({
      date: today,
      defaultCurrency: body.default_currency ?? DEFAULT_CURRENCY,
      duplicateOfId: duplicateOfId ?? undefined,
      expense: successData(duplicateQuery.data?.data) ?? null,
      groupId: groupId ?? undefined,
      groups: groups.map((group) => ({
        currency: group.default_currency,
        id: group.id,
        members: (group.members ?? []).map((member) => ({
          id: member.id,
          isDeleted: member.is_deleted,
          weight: member.default_weight ?? null,
        })),
      })),
      meId: body.id,
      personIds: friendId ? [friendId] : [],
    })
  }, [
    duplicateOfId,
    duplicateQuery.data,
    friendId,
    groupId,
    groupsQuery.data,
    groupsQuery.error,
    groupsQuery.isFetching,
    groupsQuery.isLoading,
    meQuery.data,
    meQuery.isFetching,
    queryClient,
    today,
  ])

  const [ready, setReady] = useState<{
    state: ExpenseEditorState<EditorReceipt>
    originalDate?: string
  } | null>(null)
  useEffect(() => {
    if (ready === null && seedState !== null) {
      setReady({ state: seedState, originalDate: duplicate?.date })
    }
  }, [duplicate?.date, ready, seedState])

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
      {me && ready ? (
        <ExpenseEditorForm
          categories={categories}
          initialState={ready.state}
          originalDate={ready.originalDate}
          me={me}
          onClose={() => router.back()}
          onSaved={(saved) => {
            router.back()
            if (duplicateOfId !== null) {
              router.push(`/expense/${saved.id}`)
            }
          }}
          previousExpense={null}
        />
      ) : error ? (
        <EditorLoadFailure
          message="Couldn't load the form."
          onCancel={() => router.back()}
          onRetry={retry}
          title={duplicateOfId === null ? "Add expense" : "Duplicate expense"}
        />
      ) : duplicateMissing ? (
        <EditorLoadFailure
          message="That expense is not available any more."
          onCancel={() => router.back()}
          onRetry={retry}
          title="Duplicate expense"
        />
      ) : (
        <ExpenseEditorSkeleton
          mode={duplicateOfId === null ? "create" : "duplicate"}
          onCancel={() => router.back()}
        />
      )}
    </>
  )
}
