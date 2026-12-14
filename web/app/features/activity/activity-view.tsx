import {
  activityAmountLabel,
  activityTarget,
  collectNewActivityIds,
  describeActivity,
  partitionNewActivities,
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
import { Money } from "~/components/money"
import { PersonAvatar } from "~/components/person-avatar"
import { Badge } from "~/components/ui/badge"
import { Button } from "~/components/ui/button"
import { useExpenseEditor } from "~/features/expense-editor/editor-context"
import type { getV1ActivityResponse } from "~/generated/api/client"
import {
  getGetV1ActivityQueryKey,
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

const READ_CHUNK = 200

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

const WORD_TONE = {
  muted: "text-muted-foreground",
  owe: "text-owe",
  owed: "text-owed",
} as const

function ActivityRow({
  activity,
  meId,
  defaultCurrency,
  onOpen,
}: {
  activity: ActivityBody
  meId: string
  defaultCurrency: string
  onOpen: (activity: ActivityBody) => void
}) {
  const segments = describeActivity(activity, meId)
  const label = activityAmountLabel(activity, defaultCurrency)
  const target = activityTarget(activity, meId)
  const signedMinor =
    label?.sign === "-" ? -label.amountMinor : (label?.amountMinor ?? 0)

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
            amountMinor={signedMinor}
            currency={label.currency}
            signDisplay={label.sign === null ? "never" : "always"}
            tone={label.tone}
          />
          {label.word && (
            <span className={cn("text-[11px]", WORD_TONE[label.tone])}>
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
      onClick={() => onOpen(activity)}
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
          ? "rounded-full bg-primary px-3.5 py-1.5 font-medium text-primary-foreground text-sm"
          : "rounded-full border border-border bg-transparent px-3.5 py-1.5 text-sm hover:bg-muted/50"
      }
      onClick={onClick}
      type="button"
    >
      {children}
    </button>
  )
}

export function ActivityView() {
  const { shell } = useOutletContext<AppShellContext>()
  const { openExpenseEditor } = useExpenseEditor()
  const queryClient = useQueryClient()
  const markRead = usePostV1ActivityRead()
  const unreadQuery = useGetV1ActivityUnreadCount()
  const loadMoreRef = useRef<HTMLDivElement | null>(null)
  const [fromOthers, setFromOthers] = useState(false)
  const [newIds, setNewIds] = useState<string[]>([])
  const newIdsRef = useRef<string[]>([])
  const activeRef = useRef(false)
  const flushRef = useRef<(keepalive?: boolean) => void>(() => undefined)

  useEffect(() => {
    flushRef.current = (keepalive = false) => {
      const ids = newIdsRef.current
      if (ids.length === 0) {
        return
      }
      newIdsRef.current = []
      setNewIds([])
      for (let index = 0; index < ids.length; index += READ_CHUNK) {
        const chunk = ids.slice(index, index + READ_CHUNK)
        if (keepalive) {
          void postV1ActivityRead(
            { activity_ids: chunk },
            { keepalive: true }
          ).catch(() => undefined)
        } else {
          void markRead
            .mutateAsync({ data: { activity_ids: chunk } })
            .then(() => queryClient.invalidateQueries())
            .catch(() => undefined)
        }
      }
    }
  })

  useEffect(() => {
    activeRef.current = true
    return () => {
      activeRef.current = false
      flushRef.current()
    }
  }, [])

  useEffect(() => {
    const onPageHide = () => flushRef.current(true)
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        flushRef.current()
      } else {
        activeRef.current = true
        setFromOthers(false)
      }
    }
    window.addEventListener("pagehide", onPageHide)
    document.addEventListener("visibilitychange", onVisibility)
    return () => {
      window.removeEventListener("pagehide", onPageHide)
      document.removeEventListener("visibilitychange", onVisibility)
    }
  }, [])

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
  })

  const activities =
    query.data?.pages.flatMap(
      (page) => successData(page.data)?.activities ?? []
    ) ?? []

  useEffect(() => {
    if (!activeRef.current) {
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
  const unreadCount =
    successData(unreadQuery.data?.data)?.count ??
    unreadActivityIds(activities).length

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

  const markAllRead = () => {
    void markRead
      .mutateAsync({ data: {} })
      .then(() => {
        newIdsRef.current = []
        setNewIds([])
        return queryClient.invalidateQueries()
      })
      .catch(() => undefined)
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
            All
          </FilterPill>
          <FilterPill onClick={() => setFromOthers(true)} selected={fromOthers}>
            From others
          </FilterPill>
        </div>
        <Button
          disabled={unreadCount === 0 || markRead.isPending}
          onClick={markAllRead}
          size="sm"
          variant="ghost"
        >
          Mark all read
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
            Nothing from others yet.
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
                  New since your last visit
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
