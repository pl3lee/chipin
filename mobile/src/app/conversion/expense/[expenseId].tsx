import { useLocalSearchParams } from "expo-router"

import { ConversionDetail } from "@/components/conversion/conversion-detail"
import { EmptyState } from "@/components/empty-state"
import { ErrorNotice } from "@/components/error-notice"
import { Screen } from "@/components/screen"
import { SkeletonList } from "@/components/skeleton"
import { useGetV1ExpensesByExpenseId } from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { describeError } from "@/lib/errors"
import { usePullToRefresh } from "@/lib/use-pull-to-refresh"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"

export default function ConversionFromExpenseScreen() {
  const params = useLocalSearchParams<{ expenseId: string }>()
  const expenseId = typeof params.expenseId === "string" ? params.expenseId : ""
  const subscribed = useScreenSubscribed()
  const expenseQuery = useGetV1ExpensesByExpenseId(expenseId, {
    query: { subscribed },
  })
  const { onRefresh, refreshing } = usePullToRefresh([expenseQuery.refetch])
  const expense = successData(expenseQuery.data?.data)

  if (expense?.conversion_id) {
    return <ConversionDetail conversionId={expense.conversion_id} />
  }

  return (
    <Screen onRefresh={onRefresh} refreshing={refreshing}>
      {expenseQuery.isLoading ? <SkeletonList rows={3} /> : null}
      {!expenseQuery.isLoading && expenseQuery.error ? (
        <ErrorNotice message={describeError(expenseQuery.error)} />
      ) : null}
      {!expenseQuery.isLoading && !expense && !expenseQuery.error ? (
        <EmptyState
          body="It may have been removed, or that entry is not a conversion."
          title="This conversion is not available."
        />
      ) : null}
    </Screen>
  )
}
