import {
  type ActivityTarget,
  activityEffect,
  activityTarget,
  describeActivity,
} from "@chipin/core/activity"
import type { ActivityBody } from "@chipin/core/generated/model"
import {
  type InfiniteData,
  useInfiniteQuery,
  useQueryClient,
} from "@tanstack/react-query"
import { Activity as ActivityIcon, ChevronRight, Sparkles } from "lucide-react"
import { useEffect, useRef } from "react"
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
  usePostV1ActivityRead,
} from "~/generated/api/client"
import { successData } from "~/lib/api-response"
import type { AppShellContext } from "~/routes/app-layout"

import {
  activityTimeLabel,
  groupActivitiesByDay,
  unreadActivityIds,
} from "./activity"

const targetPath = (target: ActivityTarget): string => {
  if (target.kind === "group") {
    return `/app/groups/${target.id}`
  }
  if (target.kind === "friend") {
    return `/app/friends/${target.id}`
  }
  return `?expense=${target.id}`
}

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
}: {
  activity: ActivityBody
  meId: string
  defaultCurrency: string
}) {
  const segments = describeActivity(activity, meId)
  const effect = activityEffect(activity, defaultCurrency)
  const target = activityTarget(activity, meId)

  const content = (
    <div className="flex items-start gap-3 py-3">
      <ActorAvatar activity={activity} />
      <div className="min-w-0 flex-1">
        <p className="text-sm leading-snug">
          {!activity.read && (
            <span
              aria-hidden
              className="mr-1.5 inline-block size-1.5 rounded-full bg-primary align-middle"
            />
          )}
          {segments.map((segment) =>
            segment.emphasis ? (
              <strong className="font-medium" key={segment.id}>
                {segment.text}
              </strong>
            ) : (
              <span key={segment.id}>{segment.text}</span>
            )
          )}
          {effect && (
            <span className="whitespace-nowrap text-muted-foreground">
              {" · "}
              {effect.label}{" "}
              <Money
                amountMinor={effect.amountMinor}
                currency={effect.currency}
                tone={effect.tone}
              />
            </span>
          )}
        </p>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground text-xs">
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
      to={targetPath(target)}
    >
      {content}
    </Link>
  )
}

export function ActivityView() {
  const { shell } = useOutletContext<AppShellContext>()
  const { openExpenseEditor } = useExpenseEditor()
  const queryClient = useQueryClient()
  const markRead = usePostV1ActivityRead()
  const handled = useRef(new Set<string>())
  const loadMoreRef = useRef<HTMLDivElement | null>(null)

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
      getV1Activity(pageParam ? { cursor: pageParam } : undefined),
    queryKey: getGetV1ActivityQueryKey(),
  })

  const activities =
    query.data?.pages.flatMap(
      (page) => successData(page.data)?.activities ?? []
    ) ?? []
  const days = groupActivitiesByDay(activities, new Date())
  const unreadIds = unreadActivityIds(activities)
  const unreadKey = unreadIds.join(",")

  useEffect(() => {
    const fresh = unreadKey
      ? unreadKey.split(",").filter((id) => !handled.current.has(id))
      : []
    if (fresh.length === 0) {
      return
    }

    const timer = window.setTimeout(() => {
      for (const id of fresh) {
        handled.current.add(id)
      }
      void markRead
        .mutateAsync({ data: { activity_ids: fresh } })
        .then(() => queryClient.invalidateQueries())
        .catch(() => undefined)
    }, 1000)

    return () => window.clearTimeout(timer)
  }, [unreadKey, markRead, queryClient])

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

  return (
    <div className="py-5 lg:py-8">
      <h1 className="font-heading font-semibold text-3xl tracking-tight sm:text-4xl">
        Activity
      </h1>

      {query.isPending ? (
        <div className="mt-6 space-y-3">
          {[0, 1, 2, 3].map((row) => (
            <div className="flex items-start gap-3" key={row}>
              <span className="size-8 animate-pulse rounded-full bg-muted" />
              <div className="flex-1 space-y-2 pt-1">
                <span className="block h-3.5 w-2/3 animate-pulse rounded-sm bg-muted" />
                <span className="block h-3 w-24 animate-pulse rounded-sm bg-muted" />
              </div>
            </div>
          ))}
        </div>
      ) : activities.length === 0 ? (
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
      ) : (
        <div className="mt-6 space-y-6">
          {days.map((day) => (
            <section key={day.key}>
              <h2 className="pb-2 font-medium text-muted-foreground text-xs">
                {day.label}
              </h2>
              <ul className="divide-y divide-border/70">
                {day.activities.map((activity) => (
                  <li key={activity.id}>
                    <ActivityRow
                      activity={activity}
                      defaultCurrency={shell.me.defaultCurrency}
                      meId={shell.me.id}
                    />
                  </li>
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
