import {
  ACTIVITY_LABELS,
  activityAmountLabel,
  activityReadBatches,
  activityTarget,
  describeActivity,
  nextUnreadCount,
  setActivitiesRead,
} from "@chipin/core/activity"
import type { ActivityBody } from "@chipin/core/generated/model"
import {
  type InfiniteData,
  useInfiniteQuery,
  useQueryClient,
} from "@tanstack/react-query"
import { Activity as ActivityIcon, ChevronRight, Sparkles } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { Link, useOutletContext } from "react-router"
import { EmptyState } from "~/components/empty-state"
import { Money, toneClassName } from "~/components/money"
import { PersonAvatar } from "~/components/person-avatar"
import { Badge } from "~/components/ui/badge"
import { Button } from "~/components/ui/button"
import { useExpenseEditor } from "~/features/expense-editor/editor-context"
import type {
  getV1ActivityResponse,
  getV1ActivityUnreadCountResponse,
} from "~/generated/api/client"
import {
  getGetV1ActivityQueryKey,
  getGetV1ActivityUnreadCountQueryKey,
  getV1Activity,
  postV1ActivityRead,
  useGetV1ActivityUnreadCount,
  usePostV1ActivityRead,
} from "~/generated/api/client"
import { successData } from "~/lib/api-response"
import { cn } from "~/lib/utils"
import type { AppShellContext } from "~/routes/app-layout"

import {
  activityTimeLabel,
  groupActivitiesByDay,
  targetPath,
  unreadActivityIds,
} from "./activity"

function ActorAvatar({ activity }: { activity: ActivityBody }) {
  if (!activity.actor) {
    return (
      <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <ActivityIcon className="size-4" />
      </span>
    )
  }

  return (
    <PersonAvatar
      id={activity.actor.id}
      isPlaceholder={activity.actor.is_placeholder}
      name={activity.actor.name}
    />
  )
}

function ActivityRow({
  activity,
  meId,
  defaultCurrency,
  onOpen,
}: {
  activity: ActivityBody
  meId: string
  defaultCurrency: string
  onOpen: (activity: ActivityBody, modified: boolean) => void
}) {
  const segments = describeActivity(activity, meId)
  const label = activityAmountLabel(activity, defaultCurrency)
  const target = activityTarget(activity, meId)

  const content = (
    <div className="flex items-start gap-3 py-3">
      <span className="mt-2.5 flex w-2 shrink-0 justify-center">
        {!activity.read && (
          <span className="size-1.5 rounded-full bg-primary" />
        )}
      </span>
      <ActorAvatar activity={activity} />
      <div className="min-w-0 flex-1">
        <p className="text-sm leading-snug">
          {segments.map((segment) =>
            segment.emphasis ? (
              <strong className="font-medium" key={segment.id}>
                {segment.text}
              </strong>
            ) : (
              <span key={segment.id}>{segment.text}</span>
            )
          )}
        </p>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground text-xs">
          {activity.group_name ? <span>{activity.group_name}</span> : null}
          {activity.group_name ? <span aria-hidden>·</span> : null}
          <time dateTime={activity.created_at}>
            {activityTimeLabel(activity.created_at)}
          </time>
          {activity.via_agent && (
            <Badge variant="outline">
              <Sparkles />
              via agent
            </Badge>
          )}
          {!activity.read && <span className="sr-only">Unread</span>}
        </div>
      </div>
      {label && (
        <div className="flex shrink-0 flex-col items-end gap-0.5">
          <Money
            amountMinor={label.amountMinor}
            currency={label.currency}
            signDisplay={label.sign === null ? "never" : "always"}
            tone={label.tone}
          />
          {label.word && (
            <span className={cn("text-[11px]", toneClassName[label.tone])}>
              {label.word}
            </span>
          )}
        </div>
      )}
      {target && (
        <ChevronRight className="mt-1.5 size-4 shrink-0 text-muted-foreground" />
      )}
    </div>
  )

  if (!target) {
    return content
  }

  return (
    <Link
      className="block hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
      onClick={(event) =>
        onOpen(
          activity,
          event.ctrlKey || event.metaKey || event.shiftKey || event.button !== 0
        )
      }
      to={targetPath(target)}
    >
      {content}
    </Link>
  )
}

function FilterPill({
  selected,
  onClick,
  children,
}: {
  selected: boolean
  onClick: () => void
  children: string
}) {
  return (
    <button
      aria-pressed={selected}
      className={
        selected
          ? "rounded-full border border-transparent bg-accent px-3.5 py-1.5 font-medium text-accent-foreground text-sm"
          : "rounded-full border border-primary/40 bg-transparent px-3.5 py-1.5 text-primary text-sm hover:bg-accent/40"
      }
      onClick={onClick}
      type="button"
    >
      {children}
    </button>
  )
}

type PendingRead = { flipped: number; ids: ReadonlySet<string> | null }

export function ActivityView() {
  const { shell } = useOutletContext<AppShellContext>()
  const { openExpenseEditor } = useExpenseEditor()
  const queryClient = useQueryClient()
  const markRead = usePostV1ActivityRead()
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
      select: (response) =>
        response?.status === 200
          ? { ...response, data: { count: pendingCount(response.data.count) } }
          : response,
    },
  })
  const loadMoreRef = useRef<HTMLDivElement | null>(null)
  const [fromOthers, setFromOthers] = useState(false)
  const activitiesRef = useRef<ActivityBody[]>([])
  const flushRef = useRef<() => void>(() => undefined)
  const skipFlushRef = useRef(false)
  const prevUnreadRef = useRef<number | undefined>(undefined)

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

  const sendRead = (ids: string[] | null, send: () => Promise<unknown>) => {
    void queryClient.cancelQueries({ queryKey: ["/v1/activity"] })
    const flipped = applyReadState(ids === null ? null : new Set(ids), true)
    const entry: PendingRead = {
      flipped: flipped.length,
      ids: ids === null ? null : new Set(ids),
    }
    pendingRef.current = [...pendingRef.current, entry]
    setPendingVersion((value) => value + 1)
    void send()
      .catch(() => undefined)
      .finally(() => {
        pendingRef.current = pendingRef.current.filter((item) => item !== entry)
        setPendingVersion((value) => value + 1)
        void queryClient.invalidateQueries()
      })
  }

  const flushRead = () => {
    for (const batch of activityReadBatches(activitiesRef.current)) {
      sendRead(batch, () =>
        postV1ActivityRead({ activity_ids: batch }, { keepalive: true })
      )
    }
  }

  useEffect(() => {
    flushRef.current = flushRead
  })

  useEffect(() => {
    skipFlushRef.current = false
  }, [])

  useEffect(() => {
    return () => {
      if (!skipFlushRef.current) {
        flushRef.current()
      }
    }
  }, [])

  useEffect(() => {
    const onPageHide = () => flushRef.current()
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        flushRef.current()
      } else {
        skipFlushRef.current = false
        void queryClient.invalidateQueries()
      }
    }
    window.addEventListener("pagehide", onPageHide)
    document.addEventListener("visibilitychange", onVisibility)
    return () => {
      window.removeEventListener("pagehide", onPageHide)
      document.removeEventListener("visibilitychange", onVisibility)
    }
  }, [queryClient])

  const activityParams = fromOthers ? { from_others: true } : undefined
  const query = useInfiniteQuery<
    getV1ActivityResponse,
    Error,
    InfiniteData<getV1ActivityResponse>,
    readonly unknown[],
    string | undefined
  >({
    getNextPageParam: (lastPage) =>
      successData(lastPage.data)?.next_cursor ?? undefined,
    initialPageParam: undefined,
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
  })

  const activities =
    query.data?.pages.flatMap(
      (page) => successData(page.data)?.activities ?? []
    ) ?? []

  useEffect(() => {
    activitiesRef.current = activities
  }, [activities])

  const fresh = activities.filter((activity) => !activity.read)
  const rest = activities.filter((activity) => activity.read)
  const days = groupActivitiesByDay(rest, new Date())
  const unreadCount =
    successData(unreadQuery.data?.data)?.count ??
    unreadActivityIds(activities).length

  useEffect(() => {
    const previous = prevUnreadRef.current
    prevUnreadRef.current = unreadCount
    if (previous !== undefined && unreadCount > previous) {
      void queryClient.invalidateQueries({
        queryKey: getGetV1ActivityQueryKey(
          fromOthers ? { from_others: true } : undefined
        ),
      })
    }
  }, [fromOthers, queryClient, unreadCount])

  const markOneRead = (activity: ActivityBody, modified: boolean) => {
    const target = activityTarget(activity, shell.me.id)
    if (!modified && (target?.kind === "group" || target?.kind === "friend")) {
      skipFlushRef.current = true
    }
    if (activity.read) {
      return
    }
    sendRead([activity.id], () =>
      markRead.mutateAsync({ data: { activity_ids: [activity.id] } })
    )
  }

  const markAllRead = () => {
    sendRead(null, () => markRead.mutateAsync({ data: {} }))
  }

  useEffect(() => {
    const node = loadMoreRef.current
    if (!node || !query.hasNextPage) {
      return
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !query.isFetchingNextPage) {
          void query.fetchNextPage()
        }
      },
      { rootMargin: "400px" }
    )

    observer.observe(node)
    return () => observer.disconnect()
  }, [query.hasNextPage, query.isFetchingNextPage, query.fetchNextPage])

  const row = (activity: ActivityBody) => (
    <ActivityRow
      activity={activity}
      defaultCurrency={shell.me.defaultCurrency}
      meId={shell.me.id}
      onOpen={markOneRead}
    />
  )

  return (
    <div className="py-5 lg:py-8">
      <h1 className="font-heading font-semibold text-3xl tracking-tight sm:text-4xl">
        Activity
      </h1>

      <div className="mt-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <FilterPill
            onClick={() => setFromOthers(false)}
            selected={!fromOthers}
          >
            {ACTIVITY_LABELS.all}
          </FilterPill>
          <FilterPill onClick={() => setFromOthers(true)} selected={fromOthers}>
            {ACTIVITY_LABELS.fromOthers}
          </FilterPill>
        </div>
        <Button
          disabled={unreadCount === 0 || markRead.isPending}
          onClick={markAllRead}
          size="sm"
          variant="ghost"
        >
          {ACTIVITY_LABELS.markAllRead}
        </Button>
      </div>

      {query.isPending ? (
        <div className="mt-6 space-y-3">
          {[0, 1, 2, 3].map((rowIndex) => (
            <div className="flex items-start gap-3" key={rowIndex}>
              <span className="size-8 animate-pulse rounded-full bg-muted" />
              <div className="flex-1 space-y-2 pt-1">
                <span className="block h-3.5 w-2/3 animate-pulse rounded-sm bg-muted" />
                <span className="block h-3 w-24 animate-pulse rounded-sm bg-muted" />
              </div>
            </div>
          ))}
        </div>
      ) : activities.length === 0 ? (
        fromOthers ? (
          <p className="mt-6 text-muted-foreground text-sm">
            {ACTIVITY_LABELS.nothingFromOthers}
          </p>
        ) : (
          <div className="mt-6">
            <EmptyState
              action={
                <Button onClick={() => openExpenseEditor()}>
                  Add the first expense
                </Button>
              }
              description="Add an expense or record a payment and everything that happens will land here."
              icon={ActivityIcon}
              title="Nothing has happened yet"
            />
          </div>
        )
      ) : (
        <div className="mt-6 space-y-6">
          {fresh.length > 0 && (
            <section>
              <div className="flex items-center gap-3 pb-2">
                <h2 className="font-semibold text-primary text-xs uppercase tracking-wider">
                  {ACTIVITY_LABELS.newSinceVisit}
                </h2>
                <span className="h-px flex-1 bg-border" />
              </div>
              <ul className="divide-y divide-border/70">
                {fresh.map((activity) => (
                  <li key={activity.id}>{row(activity)}</li>
                ))}
              </ul>
            </section>
          )}
          {days.map((day) => (
            <section key={day.key}>
              <h2 className="pb-2 font-medium text-muted-foreground text-xs">
                {day.label}
              </h2>
              <ul className="divide-y divide-border/70">
                {day.activities.map((activity) => (
                  <li key={activity.id}>{row(activity)}</li>
                ))}
              </ul>
            </section>
          ))}

          <div
            className="flex flex-col items-center gap-2 py-2"
            ref={loadMoreRef}
          >
            {query.hasNextPage ? (
              <Button
                disabled={query.isFetchingNextPage}
                onClick={() => void query.fetchNextPage()}
                size="sm"
                variant="outline"
              >
                {query.isFetchingNextPage
                  ? "Loading older activity..."
                  : "Load older activity"}
              </Button>
            ) : null}
          </div>
        </div>
      )}
    </div>
  )
}
