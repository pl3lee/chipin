import { View } from "react-native"

import { Divider } from "@/components/divider"
import { EmptyState } from "@/components/empty-state"
import { ErrorNotice } from "@/components/error-notice"
import { ScreenHeader } from "@/components/header"
import { Money } from "@/components/money"
import { Screen } from "@/components/screen"
import { SkeletonList } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { useGetV1Activity, useGetV1Me } from "@/generated/api/client"
import {
  activityEffect,
  describeActivity,
  groupActivitiesByDay,
} from "@/lib/activity"
import { successData } from "@/lib/api-response"
import { formatTime } from "@/lib/date"
import { describeError } from "@/lib/errors"
import { useTheme } from "@/theme/use-theme"

export default function ActivityScreen() {
  const { colors } = useTheme()
  const activityQuery = useGetV1Activity({ limit: "50" })
  const meQuery = useGetV1Me()
  const me = successData(meQuery.data?.data)
  const activities = successData(activityQuery.data?.data)?.activities ?? []
  const days = groupActivitiesByDay(activities, new Date())
  const meId = me?.id ?? ""
  const defaultCurrency = me?.default_currency ?? "USD"
  const error = activityQuery.error ?? meQuery.error

  const refresh = () => {
    void Promise.all([activityQuery.refetch(), meQuery.refetch()])
  }

  return (
    <Screen
      onRefresh={refresh}
      refreshing={activityQuery.isFetching || meQuery.isFetching}
    >
      <ScreenHeader title="Activity" />

      {activityQuery.isLoading || meQuery.isLoading ? (
        <SkeletonList rows={4} />
      ) : null}

      {error ? (
        <ErrorNotice message={describeError(error)} onRetry={refresh} />
      ) : null}

      {!activityQuery.isLoading && !error && activities.length === 0 ? (
        <EmptyState
          body="Add an expense and it shows up here."
          title="No activity yet."
        />
      ) : null}

      {days.map((day) => (
        <View key={day.key} style={{ gap: 8 }}>
          <AppText tone="muted" variant="small">
            {day.label}
          </AppText>
          <View
            style={{
              backgroundColor: colors.card,
              borderColor: colors.border,
              borderRadius: 12,
              borderWidth: 1,
              overflow: "hidden",
            }}
          >
            {day.activities.map((activity, index) => {
              const effect = activityEffect(activity, defaultCurrency)
              const segments = describeActivity(activity, meId)

              return (
                <View key={activity.id}>
                  <View style={{ gap: 4, padding: 14 }}>
                    <View
                      style={{
                        alignItems: "center",
                        flexDirection: "row",
                        gap: 8,
                      }}
                    >
                      {!activity.read ? (
                        <View
                          accessibilityLabel="Unread"
                          style={{
                            backgroundColor: colors.accent,
                            borderRadius: 3,
                            height: 6,
                            width: 6,
                          }}
                        />
                      ) : null}
                      <AppText style={{ flex: 1 }} variant="small">
                        {segments.map((segment) => (
                          <AppText
                            key={segment.id}
                            style={
                              segment.emphasis
                                ? { fontFamily: "Geist_500Medium" }
                                : undefined
                            }
                            variant="small"
                          >
                            {segment.text}
                          </AppText>
                        ))}
                        {effect ? (
                          <>
                            {" · "}
                            <AppText tone={effect.tone} variant="small">
                              {effect.label}{" "}
                              <Money
                                amountMinor={effect.amountMinor}
                                currency={effect.currency}
                                tone={effect.tone}
                              />
                            </AppText>
                          </>
                        ) : null}
                      </AppText>
                    </View>
                    <AppText tone="muted" variant="caption">
                      {formatTime(activity.created_at)}
                      {activity.via_agent ? " · via agent" : ""}
                    </AppText>
                  </View>
                  {index < day.activities.length - 1 ? <Divider /> : null}
                </View>
              )
            })}
          </View>
        </View>
      ))}
    </Screen>
  )
}
