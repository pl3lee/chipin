import {
  ACTIVITY_LABELS,
  activityReadBatches,
  activityTarget,
  nextUnreadCount,
  setActivitiesRead,
} from "@chipin/core/activity"
import type { ActivityBody } from "@chipin/core/generated/model"
import {
  type InfiniteData,
  useInfiniteQuery,
  useQueryClient,
} from "@tanstack/react-query"
import { useNavigation, useRouter } from "expo-router"
import { useEffect, useRef, useState } from "react"
import { Alert, AppState, FlatList, Pressable, View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"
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
import {
  getGetV1ActivityQueryKey,
  getGetV1ActivityUnreadCountQueryKey,
  getV1Activity,
  type getV1ActivityResponse,
  type getV1ActivityUnreadCountResponse,
  useGetV1ActivityUnreadCount,
  useGetV1Me,
  usePostV1ActivityRead,
} from "@/generated/api/client"
import {
  type ActivityDay,
  groupActivitiesByDay,
  unreadActivityIds,
} from "@/lib/activity-feed"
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

type PendingRead = { flipped: number; ids: ReadonlySet<string> | null }

export default function ActivityScreen() {
  const router = useRouter()
  const queryClient = useQueryClient()
  const { colors } = useTheme()
  const subscribed = useScreenSubscribed()
  const meQuery = useGetV1Me({ query: { subscribed } })
  const applyPending = (activities: ActivityBody[]): ActivityBody[] => {
    let next = activities
    for (const entry of pendingRef.current) {
      next = setActivitiesRead([next], entry.ids, true).pages[0] ?? next
    }
    return next
  }

  const pendingCount = (count: number): number => {
    let next = count
    for (const entry of pendingRef.current) {
      next = nextUnreadCount(next, entry.ids, true, entry.flipped)
    }
    return next
  }

  const [pendingVersion, setPendingVersion] = useState(0)
  void pendingVersion
  const pendingRef = useRef<PendingRead[]>([])
  const unreadQuery = useGetV1ActivityUnreadCount({
    query: {
      subscribed,
      select: (response) =>
        response?.status === 200
          ? { ...response, data: { count: pendingCount(response.data.count) } }
          : response,
    },
  })
  const markRead = usePostV1ActivityRead()
  const navigation = useNavigation()
  const [fromOthers, setFromOthers] = useState(false)
  const activitiesRef = useRef<ActivityBody[]>([])
  const flushRef = useRef<() => void>(() => undefined)
  const tabSelectedRef = useRef(false)
  const prevUnreadRef = useRef<number | undefined>(undefined)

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
    queryFn: ({ pageParam }) =>
      getV1Activity({
        ...(activityParams ?? {}),
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    queryKey: getGetV1ActivityQueryKey(activityParams),
    select: (data) => ({
      ...data,
      pages: data.pages.map((page) =>
        page.status === 200 && page.data.activities !== null
          ? {
              ...page,
              data: {
                ...page.data,
                activities: applyPending(page.data.activities),
              },
            }
          : page
      ),
    }),
    subscribed,
  })

  const activities =
    activityQuery.data?.pages.flatMap(
      (page) => successData(page.data)?.activities ?? []
    ) ?? []

  const applyReadState = (
    ids: ReadonlySet<string> | null,
    read: boolean
  ): string[] => {
    const flipped: string[] = []
    const seen = new Set<string>()
    queryClient.setQueriesData<InfiniteData<getV1ActivityResponse>>(
      { queryKey: ["/v1/activity"] },
      (old) => {
        if (!old) {
          return old
        }
        const validPages = old.pages.flatMap((page) =>
          page.status === 200 && page.data.activities !== null
            ? [page.data.activities]
            : []
        )
        const result = setActivitiesRead(validPages, ids, read)
        for (const id of result.flipped) {
          if (!seen.has(id)) {
            seen.add(id)
            flipped.push(id)
          }
        }
        let index = 0
        return {
          ...old,
          pages: old.pages.map((page) => {
            if (page.status !== 200 || page.data.activities === null) {
              return page
            }
            const activities = result.pages[index] ?? page.data.activities
            index += 1
            return { ...page, data: { ...page.data, activities } }
          }),
        }
      }
    )
    queryClient.setQueryData<getV1ActivityUnreadCountResponse>(
      getGetV1ActivityUnreadCountQueryKey(),
      (old) =>
        old?.status === 200
          ? {
              ...old,
              data: {
                count: nextUnreadCount(
                  old.data.count,
                  ids,
                  read,
                  flipped.length
                ),
              },
            }
          : old
    )
    return flipped
  }

  const sendRead = (
    ids: string[] | null,
    send: () => Promise<unknown>,
    onError?: (caught: unknown) => void
  ) => {
    void queryClient.cancelQueries({ queryKey: ["/v1/activity"] })
    const flipped = applyReadState(ids === null ? null : new Set(ids), true)
    const entry: PendingRead = {
      flipped: flipped.length,
      ids: ids === null ? null : new Set(ids),
    }
    pendingRef.current = [...pendingRef.current, entry]
    setPendingVersion((value) => value + 1)
    void send()
      .catch((caught: unknown) => onError?.(caught))
      .finally(() => {
        pendingRef.current = pendingRef.current.filter((item) => item !== entry)
        setPendingVersion((value) => value + 1)
        void queryClient.invalidateQueries()
      })
  }

  const flushRead = () => {
    for (const batch of activityReadBatches(activitiesRef.current)) {
      sendRead(batch, () =>
        markRead.mutateAsync({ data: { activity_ids: batch } })
      )
    }
  }

  useEffect(() => {
    flushRef.current = flushRead
  })

  useEffect(() => {
    return () => flushRef.current()
  }, [])

  useEffect(() => {
    const checkTab = () => {
      const state = navigation.getState()
      if (!state) {
        return
      }
      const selected = state.routes[state.index]?.name === "activity"
      if (tabSelectedRef.current && !selected) {
        flushRef.current()
      }
      if (!tabSelectedRef.current && selected) {
        setFromOthers(false)
      }
      tabSelectedRef.current = selected
    }
    checkTab()
    return navigation.addListener("state", checkTab)
  }, [navigation])

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (status) => {
      if (status === "background" && tabSelectedRef.current) {
        flushRef.current()
      }
    })
    return () => subscription.remove()
  }, [])

  useEffect(() => {
    activitiesRef.current = activities
  }, [activities])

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

  useEffect(() => {
    const previous = prevUnreadRef.current
    prevUnreadRef.current = unreadCount
    if (subscribed && previous !== undefined && unreadCount > previous) {
      void queryClient.invalidateQueries({
        queryKey: getGetV1ActivityQueryKey(
          fromOthers ? { from_others: true } : undefined
        ),
      })
    }
  }, [fromOthers, queryClient, subscribed, unreadCount])
  const error = activityQuery.error ?? meQuery.error

  const refresh = usePullToRefresh([
    activityQuery.refetch,
    meQuery.refetch,
    unreadQuery.refetch,
  ])

  const markAllRead = () => {
    sendRead(
      null,
      () => markRead.mutateAsync({ data: {} }),
      (caught) => {
        Alert.alert("Could not mark the activity read", describeError(caught))
      }
    )
  }

  const markOneRead = (activity: ActivityBody) => {
    if (activity.read) {
      return
    }
    sendRead([activity.id], () =>
      markRead.mutateAsync({ data: { activity_ids: [activity.id] } })
    )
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
        data={sections}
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
          ) : fromOthers ? (
            <AppText tone="muted" variant="small">
              {ACTIVITY_LABELS.nothingFromOthers}
            </AppText>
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
              <Pressable
                accessibilityRole="button"
                accessibilityState={{
                  disabled: unreadCount === 0 || markRead.isPending,
                }}
                disabled={unreadCount === 0 || markRead.isPending}
                hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }}
                onPress={() => void markAllRead()}
                style={({ pressed }) => ({
                  justifyContent: "center",
                  minHeight: 44,
                  opacity:
                    pressed || markRead.isPending || unreadCount === 0
                      ? 0.6
                      : 1,
                  paddingHorizontal: 8,
                })}
              >
                <AppText tone="accent" variant="small">
                  {markRead.isPending
                    ? "Marking read…"
                    : ACTIVITY_LABELS.markAllRead}
                </AppText>
              </Pressable>
            </View>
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
