"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import type { ActivityEventDTO } from "@chipin/contracts";
import { Activity, ArrowRight, Bot, MessageSquare, Receipt, Users } from "lucide-react";
import { toast } from "sonner";
import { loadActivityPage } from "../actions";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { redirectToLogin } from "@/components/insights/errors";
import { formatDate, relativeTime } from "@/lib/format";
import { cn } from "@/lib/utils";

type Bucket = "all" | "expenses" | "settlements" | "comments" | "members" | "agents";

const FILTERS: { key: Bucket; label: string }[] = [
  { key: "all", label: "Everything" },
  { key: "expenses", label: "Expenses" },
  { key: "settlements", label: "Settlements" },
  { key: "comments", label: "Comments" },
  { key: "members", label: "People" },
  { key: "agents", label: "Agents" },
];

function bucketOf(type: string): Exclude<Bucket, "all"> {
  if (type.startsWith("expense.comment") || type === "comment") return "comments";
  if (type.startsWith("settlement")) return "settlements";
  if (type.startsWith("agent")) return "agents";
  if (type.startsWith("expense")) return "expenses";
  if (type.startsWith("member") || type.startsWith("friend") || type.startsWith("group")) return "members";
  return "expenses";
}

function dayKey(value: string): string {
  const date = new Date(value);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function dayLabel(value: string): string {
  const date = new Date(value);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (dayKey(value) === dayKey(today.toISOString())) return "Today";
  if (dayKey(value) === dayKey(yesterday.toISOString())) return "Yesterday";
  return formatDate(date, { weekday: "long", month: "short", day: "numeric" });
}

function bucketIcon(bucket: Exclude<Bucket, "all">) {
  if (bucket === "comments") return MessageSquare;
  if (bucket === "settlements") return ArrowRight;
  if (bucket === "members") return Users;
  if (bucket === "agents") return Bot;
  return Receipt;
}

export function ActivityFeed({
  initialItems,
  initialCursor,
  initialError,
}: {
  initialItems: ActivityEventDTO[];
  initialCursor: string | null;
  initialError: string | null;
}) {
  const [events, setEvents] = useState<ActivityEventDTO[]>(initialItems);
  const [cursor, setCursor] = useState<string | null>(initialCursor);
  const [filter, setFilter] = useState<Bucket>("all");
  const [error, setError] = useState<string | null>(initialError);
  const [pending, startTransition] = useTransition();

  const filtered = useMemo(
    () => (filter === "all" ? events : events.filter((event) => bucketOf(event.type) === filter)),
    [events, filter],
  );

  const groups = useMemo(() => {
    const byDay = new Map<string, { label: string; events: ActivityEventDTO[] }>();
    for (const event of filtered) {
      const key = dayKey(event.createdAt);
      const bucket = byDay.get(key);
      if (bucket) bucket.events.push(event);
      else byDay.set(key, { label: dayLabel(event.createdAt), events: [event] });
    }
    return Array.from(byDay.values());
  }, [filtered]);

  function loadMore() {
    startTransition(async () => {
      const result = await loadActivityPage(cursor);
      if (result.unauthorized) return redirectToLogin();
      if (result.error) {
        setError(result.error);
        toast.error("Couldn't load more activity");
        return;
      }
      setEvents((current) => [...current, ...result.items]);
      setCursor(result.nextCursor);
    });
  }

  const empty = events.length === 0;

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter activity">
        {FILTERS.map((option) => {
          const active = filter === option.key;
          return (
            <button
              key={option.key}
              type="button"
              aria-pressed={active}
              onClick={() => setFilter(option.key)}
              className={cn(
                "h-8 rounded-full border px-3 text-[0.75rem] font-medium transition-colors",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green/30",
                active
                  ? "border-green/30 bg-green-soft text-green-deep"
                  : "border-line-strong bg-card text-ink-soft hover:bg-paper-deep",
              )}
            >
              {option.label}
            </button>
          );
        })}
      </div>

      {error ? (
        <p className="mb-4 rounded-xl bg-coral-soft px-3 py-2 text-[0.75rem] text-coral">
          The activity feed answered with: {error}
        </p>
      ) : null}

      {empty ? (
        <EmptyState
          icon={<Activity className="size-6" />}
          title="Nothing has happened yet"
          description="Add your first expense or settle up with a friend and it will show up here, newest first."
          action={
            <Button asChild size="sm">
              <Link href="/expenses/new">Add an expense</Link>
            </Button>
          }
        />
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line-strong/70 p-8 text-center">
          <p className="text-[0.875rem] font-medium">No {filter === "all" ? "" : filter} activity loaded</p>
          <p className="mt-1 text-[0.8125rem] text-muted">
            Try another filter{cursor ? ", or load older entries below." : "."}
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {groups.map((group) => (
            <section key={group.label} aria-label={group.label}>
              <h2 className="sticky top-14 z-10 -mx-1 mb-2 bg-paper/90 px-1 py-1 text-[0.6875rem] uppercase tracking-[0.16em] text-muted backdrop-blur lg:top-0">
                {group.label}
              </h2>
              <Card className="overflow-hidden">
                <ol className="relative">
                  {group.events.map((event, index) => (
                    <ActivityRow key={event.id} event={event} last={index === group.events.length - 1} />
                  ))}
                </ol>
              </Card>
            </section>
          ))}
        </div>
      )}

      {cursor ? (
        <div className="mt-5 flex justify-center">
          <Button variant="secondary" size="sm" onClick={loadMore} loading={pending}>
            Load more
          </Button>
        </div>
      ) : events.length > 0 ? (
        <p className="mt-5 text-center text-[0.75rem] text-muted">That's the whole feed.</p>
      ) : null}

      {pending && cursor ? (
        <div className="mt-4 space-y-2" aria-hidden="true">
          {[0, 1].map((index) => (
            <Skeleton key={index} className="h-12" />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function ActivityRow({ event, last }: { event: ActivityEventDTO; last: boolean }) {
  const bucket = bucketOf(event.type);
  const Icon = bucketIcon(bucket);
  const href = event.expenseId ? `/expenses/${event.expenseId}` : event.groupId ? `/groups/${event.groupId}` : null;
  // GET /api/activity already builds a sentence that names the actor. Only prepend the name when the
  // stored text is a bare fragment (older rows), otherwise the feed would read "Maya Maya added …".
  const namesActor = event.actor ? event.summary.includes(event.actor.name) : false;

  return (
    <li className={cn("relative flex gap-3 px-4 py-3.5", !last && "border-b border-line/80")}>
      <div className="relative shrink-0">
        {event.actor ? (
          <Avatar name={event.actor.name} color={event.actor.avatarColor} size={30} />
        ) : (
          <span className="flex size-[30px] items-center justify-center rounded-full bg-paper-deep text-muted">
            <Icon className="size-3.5" />
          </span>
        )}
        <span className="absolute -bottom-0.5 -right-0.5 flex size-[15px] items-center justify-center rounded-full border border-card bg-card text-muted">
          <Icon className="size-2.5" />
        </span>
      </div>

      <div className="min-w-0 flex-1">
        <p className="text-[0.8125rem] leading-snug text-ink-soft">
          {event.actor && !namesActor ? (
            <>
              <span className="font-medium text-ink">{event.actor.name}</span>
              <span className="text-muted"> · </span>
            </>
          ) : null}
          {event.summary}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[0.6875rem] text-muted">
          <time dateTime={event.createdAt} title={formatDate(event.createdAt, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}>
            {relativeTime(event.createdAt)}
          </time>
          {event.groupName ? (
            <>
              <span aria-hidden="true">·</span>
              {event.groupId ? (
                <Link href={`/groups/${event.groupId}`} className="truncate hover:text-ink hover:underline">
                  {event.groupName}
                </Link>
              ) : (
                <span className="truncate">{event.groupName}</span>
              )}
            </>
          ) : null}
          {href ? (
            <>
              <span aria-hidden="true">·</span>
              <Link href={href} className="inline-flex items-center gap-0.5 hover:text-ink hover:underline">
                open <ArrowRight className="size-2.5" />
              </Link>
            </>
          ) : null}
        </div>
      </div>
    </li>
  );
}
