import {
  activityTarget,
  collectNewActivityIds,
  partitionNewActivities,
} from "@chipin/core/activity"
import type { ActivityBody } from "@chipin/core/generated/model"
import {
  type InfiniteData,
  useInfiniteQuery,
  useQueryClient,
} from "@tanstack/react-query"
import { useFocusEffect, useRouter } from "expo-router"
import { useCallback, useEffect, useRef, useState } from "react"
import { Alert, FlatList, Pressable, View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"
import {
  ActivityRow,
  ActivityRowSkeleton,
} from "@/components/activity/activity-row"
import { EmptyState } from "@/components/empty-state"
import { ErrorNotice } from "@/components/error-notice"
import { ScreenHeader } from "@/components/header"
import { ListCard } from "@/components/list-card"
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
const READ_CHUNK = 200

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

function FilterPill({
  selected,
  onPress,
  label,
}: {
  selected: boolean
  onPress: () => void
  label: string
}) {
  const { colors } = useTheme()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => ({
        backgroundColor: selected ? colors.accentSoft : "transparent",
        borderColor: selected ? colors.accentSoft : colors.border,
        borderRadius: 999,
        borderWidth: 1,
        opacity: pressed ? 0.6 : 1,
        paddingHorizontal: 14,
        paddingVertical: 7,
      })}
    >
      <AppText tone={selected ? "accent" : "ink"} variant="small">
        {label}
      </AppText>
    </Pressable>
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
  const [fromOthers, setFromOthers] = useState(false)
  const [newIds, setNewIds] = useState<string[]>([])
  const newIdsRef = useRef<string[]>([])
  const focusedRef = useRef(false)
  const flushRef = useRef<() => void>(() => undefined)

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
    subscribed,
  })

  const activities =
    activityQuery.data?.pages.flatMap(
      (page) => successData(page.data)?.activities ?? []
    ) ?? []

  useEffect(() => {
    flushRef.current = () => {
      const ids = newIdsRef.current
      if (ids.length === 0) {
        return
      }
      newIdsRef.current = []
      setNewIds([])
      for (let index = 0; index < ids.length; index += READ_CHUNK) {
        const chunk = ids.slice(index, index + READ_CHUNK)
        void markRead
          .mutateAsync({ data: { activity_ids: chunk } })
          .then(() => queryClient.invalidateQueries())
          .catch(() => undefined)
      }
    }
  })

  useFocusEffect(
    useCallback(() => {
      focusedRef.current = true
      return () => {
        focusedRef.current = false
        flushRef.current()
        setFromOthers(false)
      }
    }, [])
  )

  useEffect(() => {
    if (!focusedRef.current) {
      return
    }
    const next = collectNewActivityIds(newIdsRef.current, activities)
    if (next.length !== newIdsRef.current.length) {
      newIdsRef.current = next
      setNewIds(next)
    }
  }, [activities])

  const { fresh, rest } = partitionNewActivities(activities, newIds)
  const days = groupActivitiesByDay(rest, new Date())
  const sections: ActivityDay[] = [
    ...(fresh.length > 0
      ? [{ activities: fresh, fresh: true, key: "new", label: "" }]
      : []),
    ...days,
  ]
  const me = successData(meQuery.data?.data)
  const meId = me?.id ?? ""
  const defaultCurrency = me?.default_currency ?? "USD"
  const unreadCount =
    successData(unreadQuery.data?.data)?.count ??
    unreadActivityIds(activities).length
  const error = activityQuery.error ?? meQuery.error

  const refresh = usePullToRefresh([
    activityQuery.refetch,
    meQuery.refetch,
    unreadQuery.refetch,
  ])

  const markAllRead = async () => {
    try {
      await markRead.mutateAsync({ data: {} })
      newIdsRef.current = []
      setNewIds([])
      await queryClient.invalidateQueries()
    } catch (caught) {
      Alert.alert("Could not mark the activity read", describeError(caught))
    }
  }

  const markOneRead = (activity: ActivityBody) => {
    if (activity.read) {
      return
    }
    newIdsRef.current = newIdsRef.current.filter((id) => id !== activity.id)
    setNewIds(newIdsRef.current)
    void markRead
      .mutateAsync({ data: { activity_ids: [activity.id] } })
      .then(() => queryClient.invalidateQueries())
      .catch(() => undefined)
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
              Nothing from others yet.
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
                <FilterPill
                  label="All"
                  onPress={() => setFromOthers(false)}
                  selected={!fromOthers}
                />
                <FilterPill
                  label="From others"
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
                  {markRead.isPending ? "Marking read…" : "Mark all read"}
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
            {day.fresh ? (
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
                  New since your last visit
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
