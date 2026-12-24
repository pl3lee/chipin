import type { ScheduleBody } from "@chipin/core/generated/model"
import { formatMoney } from "@chipin/core/money"
import { useQueryClient } from "@tanstack/react-query"
import { useRouter } from "expo-router"
import { useState } from "react"
import { Alert } from "react-native"
import { ErrorNotice } from "@/components/error-notice"
import { ScreenHeader } from "@/components/header"
import { Screen } from "@/components/screen"
import {
  RecurringList,
  RecurringListSkeleton,
} from "@/components/settings/recurring-list"
import { useToast } from "@/components/toast"
import {
  useDeleteV1RecurringByScheduleId,
  useGetV1Recurring,
} from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { describeError } from "@/lib/errors"
import { scheduleTitle, stopScheduleMessage } from "@/lib/settings-recurring"
import { usePullToRefresh } from "@/lib/use-pull-to-refresh"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"

export default function RecurringScreen() {
  const router = useRouter()
  const queryClient = useQueryClient()
  const subscribed = useScreenSubscribed()
  const recurringQuery = useGetV1Recurring({ query: { subscribed } })
  const stopSchedule = useDeleteV1RecurringByScheduleId()
  const toast = useToast()
  const [error, setError] = useState<string | null>(null)

  const schedules = successData(recurringQuery.data?.data)?.schedules ?? []

  const goBack = () => {
    if (router.canGoBack()) {
      router.back()
      return
    }
    router.replace("/(tabs)/settings")
  }

  const stop = async (schedule: ScheduleBody) => {
    setError(null)
    try {
      await stopSchedule.mutateAsync({ scheduleId: schedule.id })
      await queryClient.invalidateQueries()
      toast.show({
        message: `Stopped repeating "${scheduleTitle(schedule.template.description)}".`,
      })
    } catch (caught) {
      setError(describeError(caught))
    }
  }

  const confirmStop = (schedule: ScheduleBody) => {
    Alert.alert(
      "Stop repeating?",
      stopScheduleMessage(
        schedule.template.description,
        formatMoney(schedule.template.total_minor, schedule.template.currency),
        schedule.next_date
      ),
      [
        { style: "cancel", text: "Cancel" },
        {
          onPress: () => void stop(schedule),
          style: "destructive",
          text: "Stop",
        },
      ],
      { cancelable: true }
    )
  }

  const refresh = usePullToRefresh([recurringQuery.refetch])

  return (
    <Screen refresh={refresh}>
      <ScreenHeader onBack={goBack} title="Recurring" />

      {error ? <ErrorNotice message={error} /> : null}

      {recurringQuery.isLoading ? <RecurringListSkeleton /> : null}

      {!recurringQuery.isLoading && recurringQuery.error ? (
        <ErrorNotice
          message={describeError(recurringQuery.error)}
          onRetry={refresh.retry}
        />
      ) : null}

      {!recurringQuery.isLoading && !recurringQuery.error ? (
        <RecurringList
          onOpen={(expenseId) =>
            router.push(`/expense/${expenseId}/edit?recurring=1`)
          }
          onStop={confirmStop}
          schedules={schedules}
          stopping={stopSchedule.isPending}
        />
      ) : null}
    </Screen>
  )
}
