import { useLocalSearchParams, useRouter } from "expo-router"

import {
  ConversionDetail,
  ConversionDetailSkeleton,
} from "@/components/conversion/conversion-detail"
import { EmptyState } from "@/components/empty-state"
import { ErrorNotice } from "@/components/error-notice"
import { ScreenHeader } from "@/components/header"
import { Screen } from "@/components/screen"
import { useGetV1ExpensesByExpenseId } from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { describeError } from "@/lib/errors"
import { usePullToRefresh } from "@/lib/use-pull-to-refresh"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"

export default function ConversionFromExpenseScreen() {
  const router = useRouter()
  const params = useLocalSearchParams<{ expenseId: string }>()
  const expenseId = typeof params.expenseId === "string" ? params.expenseId : ""
  const subscribed = useScreenSubscribed()
  const expenseQuery = useGetV1ExpensesByExpenseId(expenseId, {
    query: { subscribed },
  })
  const refresh = usePullToRefresh([expenseQuery.refetch])
  const expense = successData(expenseQuery.data?.data)

  const close = () => {
    if (router.canGoBack()) {
      router.back()
      return
    }
    router.replace("/(tabs)")
  }

  if (expense?.conversion_id) {
    return <ConversionDetail conversionId={expense.conversion_id} />
  }

  return (
    <Screen refresh={refresh}>
      {expenseQuery.isLoading ? (
        <>
          <ScreenHeader onBack={close} title="Conversion" />
          <ConversionDetailSkeleton />
        </>
      ) : null}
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
