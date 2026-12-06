import { useQueryClient } from "@tanstack/react-query"
import { useRouter } from "expo-router"
import { useState } from "react"
import { Alert } from "react-native"

import { ErrorNotice } from "@/components/error-notice"
import { ScreenHeader } from "@/components/header"
import { Screen } from "@/components/screen"
import { RecurringList } from "@/components/settings/recurring-list"
import { SkeletonList } from "@/components/skeleton"
import { AppText } from "@/components/text"
import {
  useDeleteV1RecurringByScheduleId,
  useGetV1Recurring,
} from "@/generated/api/client"
import type { ScheduleBody } from "@/generated/api/model"
import { successData } from "@/lib/api-response"
import { describeError } from "@/lib/errors"
import { scheduleTitle } from "@/lib/settings-recurring"
import { usePullToRefresh } from "@/lib/use-pull-to-refresh"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"

export default function RecurringScreen() {
  const router = useRouter()
  const queryClient = useQueryClient()
  const subscribed = useScreenSubscribed()
  const recurringQuery = useGetV1Recurring({ query: { subscribed } })
  const stopSchedule = useDeleteV1RecurringByScheduleId()
  const [message, setMessage] = useState<string | null>(null)

  const schedules = successData(recurringQuery.data?.data)?.schedules ?? []

  const goBack = () => {
    if (router.canGoBack()) {
      router.back()
      return
    }
    router.replace("/(tabs)/settings")
  }

  const stop = async (schedule: ScheduleBody) => {
    setMessage(null)
    try {
      await stopSchedule.mutateAsync({ scheduleId: schedule.id })
      await queryClient.invalidateQueries()
      setMessage(
        `Stopped repeating "${scheduleTitle(schedule.template.description)}".`
      )
    } catch (caught) {
      Alert.alert("Could not stop the repeat", describeError(caught))
    }
  }

  const confirmStop = (schedule: ScheduleBody) => {
    Alert.alert(
      "Stop repeating?",
      `"${scheduleTitle(
        schedule.template.description
      )}" stays. It just stops repeating.`,
      [
        { style: "cancel", text: "Cancel" },
        {
          onPress: () => void stop(schedule),
          style: "destructive",
          text: "Stop",
        },
      ]
    )
  }

  const { onRefresh, refreshing } = usePullToRefresh([recurringQuery.refetch])

  return (
    <Screen onRefresh={onRefresh} refreshing={refreshing}>
      <ScreenHeader onBack={goBack} title="Recurring" />

      {message ? (
        <AppText tone="muted" variant="small">
          {message}
        </AppText>
      ) : null}

      {recurringQuery.isLoading ? <SkeletonList rows={2} /> : null}

      {!recurringQuery.isLoading && recurringQuery.error ? (
        <ErrorNotice
          message={describeError(recurringQuery.error)}
          onRetry={onRefresh}
        />
      ) : null}

      {!recurringQuery.isLoading && !recurringQuery.error ? (
        <RecurringList
          onOpen={(expenseId) => router.push(`/expense/${expenseId}/edit`)}
          onStop={confirmStop}
          schedules={schedules}
          stopping={stopSchedule.isPending}
        />
      ) : null}
    </Screen>
  )
}
