import {
  ACTIVITY_LABELS,
  activityAmountLabel,
  activityTarget,
  describeActivity,
} from "@chipin/core/activity"
import type { ActivityBody } from "@chipin/core/generated/model"
import { midSentenceName } from "@chipin/core/person"
import {
  type InfiniteData,
  useInfiniteQuery,
  useQueryClient,
} from "@tanstack/react-query"
import {
  Activity as ActivityIcon,
  ChevronRight,
  HandCoins,
  ReceiptText,
  Sparkles,
} from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { Link, useOutletContext } from "react-router"
import { EmptyState } from "~/components/empty-state"
import { Money, toneClassName } from "~/components/money"
import { PersonAvatar } from "~/components/person-avatar"
import { Badge } from "~/components/ui/badge"
import { Button } from "~/components/ui/button"
import { useExpenseEditor } from "~/features/expense-editor/editor-context"
import type { getV1ActivityResponse } from "~/generated/api/client"
import {
  getGetV1ActivityQueryKey,
  useGetV1ActivityUnreadCount,
  useGetV1ExpensesByExpenseId,
} from "~/generated/api/client"
import { successData } from "~/lib/api-response"
import { cn } from "~/lib/utils"
import type { AppShellContext } from "~/routes/app-layout"
import {
  activityPaymentParties,
  activityTimeLabel,
  groupActivitiesByDay,
  targetPath,
  unreadActivityIds,
} from "./activity"
import {
  activityFeedQueryFn,
  activityReadsFor,
  unreadCountQueryFn,
} from "./activity-reads"

function ActorAvatar({
  activity,
  meId,
}: {
  activity: ActivityBody
  meId: string
}) {
  if (!activity.actor || activity.actor.id === meId) {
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
  const paymentEvent =
    activity.kind === "payment_recorded" ||
    activity.kind === "payment_updated" ||
    activity.subject_expense?.kind === "payment"
  const canReadParties =
    activity.subject_expense?.kind === "payment" &&
    (activity.kind === "payment_recorded" ||
      activity.kind === "payment_updated" ||
      activity.kind === "expense_restored")
  const expenseEvent = activity.kind.startsWith("expense_")
  const EventIcon = paymentEvent ? HandCoins : expenseEvent ? ReceiptText : null
  const paymentQuery = useGetV1ExpensesByExpenseId(
    canReadParties ? (activity.expense_id ?? "") : "",
    { query: { enabled: false } }
  )
  const payment = canReadParties ? successData(paymentQuery.data?.data) : null
  const parties = payment
    ? activityPaymentParties(payment, meId, activity)
    : null
  const segments = describeActivity(activity, meId)
  const label = activityAmountLabel(activity, defaultCurrency)
  const paid = label?.word === "You paid"
  const personalHeading =
    paid || label?.word === "You received" ? label.word : null
  const target = activityTarget(activity, meId)

  const content = (
    <div className="flex items-start gap-3 py-3">
      <span className="mt-2.5 flex w-2 shrink-0 justify-center">
        {!activity.read && (
          <span className="size-1.5 rounded-full bg-primary" />
        )}
      </span>
      {EventIcon ? (
        <span
          className={cn(
            "inline-flex size-8 shrink-0 items-center justify-center rounded-full",
            paymentEvent
              ? "bg-primary/10 text-primary"
              : "bg-muted text-muted-foreground"
          )}
        >
          <EventIcon aria-hidden className="size-4" />
        </span>
      ) : (
        <ActorAvatar activity={activity} meId={meId} />
      )}
      <div className="min-w-0 flex-1">
        <p className="text-sm leading-snug">
          {personalHeading ? (
            <strong className="font-medium">{personalHeading}</strong>
          ) : parties ? (
            <>
              <strong className="font-medium">{parties.payer}</strong> paid{" "}
              <strong className="font-medium">{parties.recipient}</strong>
            </>
          ) : (
            segments.map((segment) =>
              segment.emphasis ? (
                <strong className="font-medium" key={segment.id}>
                  {segment.text}
                </strong>
              ) : (
                <span key={segment.id}>{segment.text}</span>
              )
            )
          )}
        </p>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground text-xs">
          {paymentEvent ? (
            <span>Payment</span>
          ) : expenseEvent ? (
            <span>Expense</span>
          ) : null}
          {personalHeading && parties ? (
            <span>
              {paid ? `To ${parties.recipient}` : `From ${parties.payer}`}
            </span>
          ) : null}
          {personalHeading || parties ? (
            <span>
              {activity.kind === "payment_updated"
                ? "Updated"
                : activity.kind === "expense_restored"
                  ? "Restored"
                  : "Recorded"}{" "}
              by {midSentenceName(activity.actor, meId, "someone")}
            </span>
          ) : null}
          {activity.kind === "comment_added" && target?.kind === "expense" ? (
            <span>View comments</span>
          ) : null}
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
          {label.word && !personalHeading && (
            <span className={cn("text-[11px]", toneClassName[label.tone])}>
              {label.word}
            </span>
          )}
          <Money
            amountMinor={label.amountMinor}
            currency={label.currency}
            signDisplay="never"
            tone={label.tone}
          />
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
          event.altKey ||
            event.ctrlKey ||
            event.metaKey ||
            event.shiftKey ||
            event.button !== 0
        )
      }
      to={targetPath(target, activity)}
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
      className={cn(
        "min-h-11 rounded-full px-4 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
        selected
          ? "bg-primary font-medium text-primary-foreground"
          : "text-muted-foreground hover:bg-muted hover:text-foreground"
      )}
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
  const reads = activityReadsFor(queryClient)
  const unreadQuery = useGetV1ActivityUnreadCount({
    query: {
      queryFn: unreadCountQueryFn(queryClient),
    },
  })
  const loadMoreRef = useRef<HTMLDivElement | null>(null)
  const [fromOthers, setFromOthers] = useState(false)
  const [markAllPending, setMarkAllPending] = useState(false)
  const flushRef = useRef<() => void>(() => undefined)
  const skipFlushRef = useRef(false)

  const flushRead = () => {
    void reads.markShownRead({ keepalive: true }).catch(() => undefined)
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
    queryFn: activityFeedQueryFn(queryClient, activityParams),
    queryKey: getGetV1ActivityQueryKey(activityParams),
  })

  const activities =
    query.data?.pages.flatMap(
      (page) => successData(page.data)?.activities ?? []
    ) ?? []

  useEffect(() => {
    reads.noteShown(activities)
  }, [activities, reads])

  const fresh = activities.filter((activity) => !activity.read)
  const rest = activities.filter((activity) => activity.read)
  const days = groupActivitiesByDay(rest, new Date())
  const unreadCount =
    successData(unreadQuery.data?.data)?.count ??
    unreadActivityIds(activities).length

  const markOneRead = (activity: ActivityBody, modified: boolean) => {
    const target = activityTarget(activity, shell.me.id)
    if (!modified && (target?.kind === "group" || target?.kind === "friend")) {
      skipFlushRef.current = true
    }
    if (activity.read) {
      return
    }
    void reads.markRead([activity.id]).catch(() => undefined)
  }

  const markAllRead = () => {
    setMarkAllPending(true)
    void reads
      .markAll()
      .catch(() => undefined)
      .finally(() => setMarkAllPending(false))
  }

  useEffect(() => {
    const node = loadMoreRef.current
    if (!node || !query.hasNextPage || query.isError || query.isFetching) {
      return
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          void query.fetchNextPage()
        }
      },
      { rootMargin: "400px" }
    )

    observer.observe(node)
    return () => observer.disconnect()
  }, [query.hasNextPage, query.isError, query.isFetching, query.fetchNextPage])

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
        {unreadCount > 0 ? (
          <button
            className="min-h-11 shrink-0 text-foreground text-sm underline-offset-4 transition-colors hover:underline disabled:opacity-50"
            disabled={markAllPending}
            onClick={markAllRead}
            type="button"
          >
            {ACTIVITY_LABELS.markAllRead}
          </button>
        ) : null}
      </div>

      {query.isError && !query.isFetchNextPageError ? (
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <p className="text-sm" role="alert">
            {fromOthers
              ? "Couldn’t load activity from others."
              : "Couldn’t load activity."}
          </p>
          <Button
            className="min-h-11"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
            variant="outline"
          >
            Retry
          </Button>
        </div>
      ) : null}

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
        !query.isSuccess ? null : fromOthers ? (
          <div className="mt-6">
            <EmptyState
              action={
                <Button onClick={() => setFromOthers(false)} variant="outline">
                  Show all activity
                </Button>
              }
              className="border-solid bg-card"
              icon={ActivityIcon}
              title={ACTIVITY_LABELS.nothingFromOthers}
            />
          </div>
        ) : (
          <div className="mt-6">
            <EmptyState
              action={
                <Button onClick={() => openExpenseEditor()}>
                  Add the first expense
                </Button>
              }
              className="border-solid bg-card"
              description="Add an expense or record a payment and everything that happens will land here."
              icon={ActivityIcon}
              title="Nothing has happened yet."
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
              <h2 className="pb-2 font-medium text-[10px] text-muted-foreground uppercase tracking-[0.16em]">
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
            {query.isFetchNextPageError ? (
              <p className="text-sm" role="alert">
                Older activity could not load.
              </p>
            ) : null}
            {query.hasNextPage ? (
              <Button
                className="min-h-11"
                disabled={query.isFetching}
                onClick={() => void query.fetchNextPage()}
                size="sm"
                variant="outline"
              >
                {query.isFetchingNextPage
                  ? "Loading older activity..."
                  : query.isFetchNextPageError
                    ? "Retry loading older activity"
                    : "Load older activity"}
              </Button>
            ) : null}
          </div>
        </div>
      )}
    </div>
  )
}
