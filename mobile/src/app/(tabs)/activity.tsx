import { ACTIVITY_LABELS, activityTarget } from "@chipin/core/activity"
import type { ActivityBody } from "@chipin/core/generated/model"
import {
  type InfiniteData,
  useInfiniteQuery,
  useQueryClient,
} from "@tanstack/react-query"
import { useNavigation, useRouter } from "expo-router"
import {
  type ComponentRef,
  useCallback,
  useMemo,
  useRef,
  useState,
} from "react"
import { AppState, FlatList, Pressable, View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"
import {
  activityTabTransition,
  isActivityTabSelected,
  noteCommittedActivityFeed,
} from "@/components/activity/activity-read-lifecycle"
import {
  ActivityRow,
  ActivityRowSkeleton,
} from "@/components/activity/activity-row"
import { Chip } from "@/components/chip"
import { EmptyState } from "@/components/empty-state"
import { ErrorNotice } from "@/components/error-notice"
import { ScreenHeader } from "@/components/header"
import { ListCard } from "@/components/list-card"
import { contentColumn } from "@/components/screen"
import { SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { useToast } from "@/components/toast"
import {
  getGetV1ActivityQueryKey,
  type getV1ActivityResponse,
  useGetV1ActivityUnreadCount,
  useGetV1Me,
} from "@/generated/api/client"
import {
  type ActivityDay,
  groupActivitiesByDay,
  unreadActivityIds,
} from "@/lib/activity-feed"
import {
  activityFeedQueryFn,
  activityReadsFor,
  unreadCountQueryFn,
} from "@/lib/activity-reads"
import { successData } from "@/lib/api-response"
import { describeError } from "@/lib/errors"
import { usePullToRefresh } from "@/lib/use-pull-to-refresh"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"
import { useTheme } from "@/theme/use-theme"

const SKELETON_DAYS = [
  { id: "today", lines: [0, 1, 2] },
  { id: "yesterday", lines: [0, 1] },
] as const
const DAY_LABEL_WIDTH = 90

function ActivityFeedSkeleton() {
  return (
    <View style={{ gap: 18 }}>
      {SKELETON_DAYS.map((day) => (
        <View key={`activity-day-skeleton-${day.id}`} style={{ gap: 8 }}>
          <SkeletonText variant="small" width={DAY_LABEL_WIDTH} />
          <ListCard>
            {day.lines.map((line) => (
              <ActivityRowSkeleton
                key={`activity-skeleton-${day.id}-${line}`}
              />
            ))}
          </ListCard>
        </View>
      ))}
    </View>
  )
}

export default function ActivityScreen() {
  const router = useRouter()
  const navigation = useNavigation()
  const queryClient = useQueryClient()
  const toast = useToast()
  const { colors } = useTheme()
  const subscribed = useScreenSubscribed()
  const meQuery = useGetV1Me({ query: { subscribed } })
  const reads = activityReadsFor(queryClient)
  const unreadQuery = useGetV1ActivityUnreadCount({
    query: {
      subscribed,
      queryFn: unreadCountQueryFn(queryClient),
    },
  })
  const [fromOthers, setFromOthers] = useState(false)
  const [markAllPending, setMarkAllPending] = useState(false)

  const activityParams = fromOthers ? { from_others: true } : undefined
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
    queryFn: activityFeedQueryFn(queryClient, activityParams),
    queryKey: getGetV1ActivityQueryKey(activityParams),
    subscribed,
  })

  const activities = useMemo<ActivityBody[]>(
    () =>
      activityQuery.data?.pages.flatMap(
        (page) => successData(page.data)?.activities ?? []
      ) ?? [],
    [activityQuery.data]
  )

  const [tabSelected, setTabSelected] = useState(false)
  const tabSelectedRef = useRef(false)
  const navigationCleanup = useRef<(() => void) | null>(null)

  const flushRead = useCallback(() => {
    void reads.markShownRead().catch(() => undefined)
  }, [reads])

  const bindNavigation = useCallback(
    (node: ComponentRef<typeof SafeAreaView> | null) => {
      navigationCleanup.current?.()
      navigationCleanup.current = null
      if (node === null) {
        flushRead()
        return
      }
      const checkTab = () => {
        const state = navigation.getState()
        if (!state) {
          return
        }
        const selected = isActivityTabSelected(state)
        const transition = activityTabTransition(
          tabSelectedRef.current,
          selected
        )
        if (transition.flush) {
          flushRead()
        }
        if (transition.invalidate) {
          void queryClient.invalidateQueries({
            queryKey: getGetV1ActivityQueryKey(),
          })
        }
        tabSelectedRef.current = selected
        setTabSelected(selected)
      }
      const unsubscribe = navigation.addListener("state", checkTab)
      const appState = AppState.addEventListener("change", (status) => {
        if (status === "background" && tabSelectedRef.current) {
          flushRead()
        }
      })
      checkTab()
      navigationCleanup.current = () => {
        unsubscribe()
        appState.remove()
      }
    },
    [flushRead, navigation, queryClient]
  )

  const commitActiveFeed = useCallback(
    (node: FlatList<ActivityDay> | null) => {
      if (node === null) {
        return
      }
      noteCommittedActivityFeed(reads, activities, tabSelected)
    },
    [activities, reads, tabSelected]
  )

  const fresh = activities.filter((activity) => !activity.read)
  const rest = activities.filter((activity) => activity.read)
  const days = groupActivitiesByDay(rest, new Date())
  const sections: ActivityDay[] = [
    ...(fresh.length > 0
      ? [{ activities: fresh, key: "new", kind: "new" as const }]
      : []),
    ...days,
  ]
  const me = successData(meQuery.data?.data)
  const meId = me?.id ?? ""
  const defaultCurrency = me?.default_currency ?? "USD"
  const unreadCount =
    successData(unreadQuery.data?.data)?.count ??
    unreadActivityIds(activities).length

  const paginationError = activityQuery.isFetchNextPageError
    ? activityQuery.error
    : null
  const error = (paginationError ? null : activityQuery.error) ?? meQuery.error

  const refresh = usePullToRefresh([
    activityQuery.refetch,
    meQuery.refetch,
    unreadQuery.refetch,
  ])

  const markAllRead = () => {
    setMarkAllPending(true)
    void reads
      .markAll()
      .catch((caught: unknown) =>
        toast.show({
          message: `Could not mark the activity read. ${describeError(caught)}`,
        })
      )
      .finally(() => setMarkAllPending(false))
  }

  const markOneRead = (activity: ActivityBody) => {
    if (activity.read) {
      return
    }
    void reads.markRead([activity.id]).catch(() => undefined)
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
      router.push(
        activity.kind === "comment_added"
          ? {
              pathname: "/expense/[id]",
              params: { id: target.id, activity: activity.id },
            }
          : `/expense/${target.id}`
      )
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
      ref={bindNavigation}
      style={{ backgroundColor: colors.page, flex: 1 }}
    >
      <FlatList<ActivityDay>
        contentContainerStyle={{
          ...contentColumn,
          gap: 18,
          paddingBottom: 32,
          paddingHorizontal: 20,
          paddingTop: 8,
        }}
        data={sections}
        key={refresh.scrollKey}
        keyExtractor={(day) => day.key}
        ListEmptyComponent={
          error ? undefined : !activityQuery.isSuccess || !meQuery.isSuccess ? (
            <ActivityFeedSkeleton />
          ) : fromOthers ? (
            <EmptyState
              actionLabel={ACTIVITY_LABELS.showAllActivity}
              onAction={() => setFromOthers(false)}
              title={ACTIVITY_LABELS.nothingFromOthers}
            />
          ) : (
            <EmptyState
              actionLabel="Add an expense"
              body="Add an expense or record a payment and everything that happens will land here."
              onAction={() => router.push("/expense/new")}
              title={ACTIVITY_LABELS.nothingYet}
            />
          )
        }
        ListFooterComponent={
          paginationError ? (
            <ErrorNotice
              message={`Could not load older activity. ${describeError(paginationError)}`}
              onRetry={() => void activityQuery.fetchNextPage()}
              retryLabel="Retry"
            />
          ) : hasMore ? (
            <View style={{ alignItems: "center", paddingVertical: 12 }}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: loadingMore }}
                disabled={loadingMore}
                hitSlop={8}
                onPress={() => void activityQuery.fetchNextPage()}
                style={({ pressed }) => ({
                  justifyContent: "center",
                  minHeight: 44,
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
            <View
              style={{
                alignItems: "center",
                flexDirection: "row",
                justifyContent: "space-between",
                gap: 12,
              }}
            >
              <View style={{ flexDirection: "row", gap: 8 }}>
                <Chip
                  label={ACTIVITY_LABELS.all}
                  onPress={() => setFromOthers(false)}
                  selected={!fromOthers}
                />
                <Chip
                  label={ACTIVITY_LABELS.fromOthers}
                  onPress={() => setFromOthers(true)}
                  selected={fromOthers}
                />
              </View>
              {unreadCount > 0 || markAllPending ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ disabled: markAllPending }}
                  disabled={markAllPending}
                  hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }}
                  onPress={() => void markAllRead()}
                  style={({ pressed }) => ({
                    justifyContent: "center",
                    minHeight: 44,
                    opacity: pressed || markAllPending ? 0.6 : 1,
                    paddingHorizontal: 8,
                  })}
                >
                  <AppText tone="ink" variant="small">
                    {markAllPending
                      ? "Marking read…"
                      : ACTIVITY_LABELS.markAllRead}
                  </AppText>
                </Pressable>
              ) : null}
            </View>
            {error ? (
              <ErrorNotice
                message={`Could not load ${fromOthers ? "activity from others" : "activity"}. ${describeError(error)}`}
                onRetry={refresh.retry}
                retryLabel="Retry"
              />
            ) : null}
          </View>
        }
        onEndReached={() => {
          if (hasMore && !loadingMore && !error && !paginationError) {
            void activityQuery.fetchNextPage()
          }
        }}
        onEndReachedThreshold={0.4}
        ref={commitActiveFeed}
        refreshControl={refresh.control}
        renderItem={({ item: day }) => (
          <View style={{ gap: 8 }}>
            {day.kind === "new" ? (
              <View
                style={{ alignItems: "center", flexDirection: "row", gap: 10 }}
              >
                <AppText
                  style={{
                    color: colors.accent,
                    fontFamily: "Geist_500Medium",
                    fontSize: 11,
                    letterSpacing: 1.2,
                    textTransform: "uppercase",
                  }}
                  variant="caption"
                >
                  {ACTIVITY_LABELS.newSinceVisit}
                </AppText>
                <View
                  style={{ backgroundColor: colors.border, flex: 1, height: 1 }}
                />
              </View>
            ) : (
              <AppText tone="muted" variant="small">
                {day.label}
              </AppText>
            )}
            <ListCard>
              {day.activities.map((activity) => (
                <ActivityRow
                  activity={activity}
                  defaultCurrency={defaultCurrency}
                  key={activity.id}
                  meId={meId}
                  onPress={open}
                />
              ))}
            </ListCard>
          </View>
        )}
      />
    </SafeAreaView>
  )
}
