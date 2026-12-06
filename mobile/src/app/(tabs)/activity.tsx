import {
  type InfiniteData,
  useInfiniteQuery,
  useQueryClient,
} from "@tanstack/react-query"
import { useFocusEffect, useRouter } from "expo-router"
import { useCallback, useRef } from "react"
import type { ViewStyle } from "react-native"
import { Alert, FlatList, Pressable, View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"

import {
  ActivityRow,
  ActivityRowSkeleton,
} from "@/components/activity/activity-row"
import { Divider } from "@/components/divider"
import { EmptyState } from "@/components/empty-state"
import { ErrorNotice } from "@/components/error-notice"
import { ScreenHeader } from "@/components/header"
import { contentColumn } from "@/components/screen"
import { SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"
import {
  getGetV1ActivityQueryKey,
  getV1Activity,
  type getV1ActivityResponse,
  useGetV1ActivityUnreadCount,
  useGetV1Me,
  usePostV1ActivityRead,
} from "@/generated/api/client"
import type { ActivityBody } from "@/generated/api/model"
import { groupActivitiesByDay } from "@/lib/activity"
import { activityTarget, unreadActivityIds } from "@/lib/activity-feed"
import { successData } from "@/lib/api-response"
import { describeError } from "@/lib/errors"
import { pluralize } from "@/lib/plural"
import { usePullToRefresh } from "@/lib/use-pull-to-refresh"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"
import { radii, type ThemeColors } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

const SKELETON_DAYS = [
  { id: "today", lines: [0, 1, 2] },
  { id: "yesterday", lines: [0, 1] },
] as const
const DAY_LABEL_WIDTH = 90

const dayCard = (colors: ThemeColors): ViewStyle => ({
  backgroundColor: colors.card,
  borderColor: colors.border,
  borderRadius: radii.card,
  borderWidth: 1,
  overflow: "hidden",
})

function ActivityFeedSkeleton() {
  const { colors } = useTheme()

  return (
    <View style={{ gap: 18 }}>
      {SKELETON_DAYS.map((day) => (
        <View key={`activity-day-skeleton-${day.id}`} style={{ gap: 8 }}>
          <SkeletonText variant="small" width={DAY_LABEL_WIDTH} />
          <View style={dayCard(colors)}>
            {day.lines.map((line) => (
              <View key={`activity-skeleton-${day.id}-${line}`}>
                {line > 0 ? <Divider /> : null}
                <ActivityRowSkeleton />
              </View>
            ))}
          </View>
        </View>
      ))}
    </View>
  )
}

export default function ActivityScreen() {
  const router = useRouter()
  const queryClient = useQueryClient()
  const { colors } = useTheme()
  const subscribed = useScreenSubscribed()
  const meQuery = useGetV1Me({ query: { subscribed } })
  const unreadQuery = useGetV1ActivityUnreadCount({ query: { subscribed } })
  const markRead = usePostV1ActivityRead()
  const marked = useRef(new Set<string>())

  const activityQuery = useInfiniteQuery<
    getV1ActivityResponse,
    Error,
    InfiniteData<getV1ActivityResponse>,
    readonly unknown[],
    string | undefined
  >({
    getNextPageParam: (lastPage) =>
      successData(lastPage.data)?.next_cursor ?? undefined,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      getV1Activity(pageParam ? { cursor: pageParam } : undefined),
    queryKey: getGetV1ActivityQueryKey(),
    subscribed,
  })

  const activities =
    activityQuery.data?.pages.flatMap(
      (page) => successData(page.data)?.activities ?? []
    ) ?? []
  const days = groupActivitiesByDay(activities, new Date())
  const me = successData(meQuery.data?.data)
  const meId = me?.id ?? ""
  const defaultCurrency = me?.default_currency ?? "USD"
  const unreadCount =
    successData(unreadQuery.data?.data)?.count ??
    unreadActivityIds(activities).length
  const error = activityQuery.error ?? meQuery.error
  const unreadKey = unreadActivityIds(activities).join(",")

  useFocusEffect(
    useCallback(() => {
      const fresh = unreadKey
        ? unreadKey.split(",").filter((id) => !marked.current.has(id))
        : []
      if (fresh.length === 0) {
        return
      }

      const timer = setTimeout(() => {
        for (const id of fresh) {
          marked.current.add(id)
        }
        void markRead
          .mutateAsync({ data: { activity_ids: fresh } })
          .then(() => queryClient.invalidateQueries())
          .catch(() => {
            for (const id of fresh) {
              marked.current.delete(id)
            }
          })
      }, 1000)

      return () => clearTimeout(timer)
    }, [markRead, queryClient, unreadKey])
  )

  const refresh = usePullToRefresh([
    activityQuery.refetch,
    meQuery.refetch,
    unreadQuery.refetch,
  ])

  const markAllRead = async () => {
    try {
      await markRead.mutateAsync({ data: {} })
      await queryClient.invalidateQueries()
    } catch (caught) {
      Alert.alert("Could not mark the activity read", describeError(caught))
    }
  }

  const markOneRead = (activity: ActivityBody) => {
    if (activity.read || marked.current.has(activity.id)) {
      return
    }

    marked.current.add(activity.id)
    void markRead
      .mutateAsync({ data: { activity_ids: [activity.id] } })
      .then(() => queryClient.invalidateQueries())
      .catch(() => {
        marked.current.delete(activity.id)
      })
  }

  const open = (activity: ActivityBody) => {
    markOneRead(activity)
    const target = activityTarget(activity, meId)
    if (!target) {
      return
    }
    if (target.kind === "conversion") {
      router.push(`/conversion/expense/${target.id}`)
      return
    }
    if (target.kind === "expense") {
      router.push(`/expense/${target.id}`)
      return
    }
    if (target.kind === "group") {
      router.push(`/group/${target.id}`)
      return
    }
    router.push(`/friend/${target.id}`)
  }

  const hasMore = activityQuery.hasNextPage === true
  const loadingMore = activityQuery.isFetchingNextPage

  return (
    <SafeAreaView
      edges={["top", "left", "right"]}
      style={{ backgroundColor: colors.page, flex: 1 }}
    >
      <FlatList
        contentContainerStyle={{
          ...contentColumn,
          gap: 18,
          paddingBottom: 32,
          paddingHorizontal: 20,
          paddingTop: 8,
        }}
        data={days}
        key={refresh.scrollKey}
        keyExtractor={(day) => day.key}
        ListEmptyComponent={
          activityQuery.isLoading || meQuery.isLoading ? (
            <ActivityFeedSkeleton />
          ) : error ? (
            <ErrorNotice
              message={describeError(error)}
              onRetry={refresh.retry}
            />
          ) : (
            <EmptyState
              actionLabel="Add an expense"
              body="Add an expense or record a payment and everything that happens will land here."
              onAction={() => router.push("/expense/new")}
              title="Nothing has happened yet"
            />
          )
        }
        ListFooterComponent={
          hasMore ? (
            <View style={{ alignItems: "center", paddingVertical: 12 }}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: loadingMore }}
                disabled={loadingMore}
                hitSlop={8}
                onPress={() => void activityQuery.fetchNextPage()}
                style={({ pressed }) => ({
                  opacity: pressed || loadingMore ? 0.6 : 1,
                })}
              >
                <AppText tone="accent" variant="small">
                  {loadingMore
                    ? "Loading older activity…"
                    : "Load older activity"}
                </AppText>
              </Pressable>
            </View>
          ) : undefined
        }
        ListHeaderComponent={
          <View style={{ gap: 10 }}>
            <ScreenHeader title="Activity" />
            {unreadCount > 0 ? (
              <View
                style={{
                  alignItems: "center",
                  flexDirection: "row",
                  gap: 12,
                  justifyContent: "space-between",
                }}
              >
                <AppText tone="muted" variant="small">
                  {pluralize(unreadCount, "unread item")}
                </AppText>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ disabled: markRead.isPending }}
                  disabled={markRead.isPending}
                  hitSlop={8}
                  onPress={() => void markAllRead()}
                  style={({ pressed }) => ({
                    opacity: pressed || markRead.isPending ? 0.6 : 1,
                  })}
                >
                  <AppText tone="accent" variant="small">
                    {markRead.isPending ? "Marking read…" : "Mark all read"}
                  </AppText>
                </Pressable>
              </View>
            ) : null}
          </View>
        }
        onEndReached={() => {
          if (hasMore && !loadingMore) {
            void activityQuery.fetchNextPage()
          }
        }}
        onEndReachedThreshold={0.4}
        refreshControl={refresh.control}
        renderItem={({ item: day }) => (
          <View style={{ gap: 8 }}>
            <AppText tone="muted" variant="small">
              {day.label}
            </AppText>
            <View style={dayCard(colors)}>
              {day.activities.map((activity, index) => (
                <View key={activity.id}>
                  {index > 0 ? <Divider /> : null}
                  <ActivityRow
                    activity={activity}
                    defaultCurrency={defaultCurrency}
                    meId={meId}
                    onPress={open}
                  />
                </View>
              ))}
            </View>
          </View>
        )}
      />
    </SafeAreaView>
  )
}
