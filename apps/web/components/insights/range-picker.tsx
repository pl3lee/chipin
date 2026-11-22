"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { CalendarRange, ChevronDown } from "lucide-react";
import { RANGE_OPTIONS, type RangeKey } from "@/components/insights/range";
import type { GroupOption } from "@/components/insights/types";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Range presets + custom window + optional group scope. Everything is written into the URL so an
 * insights view can be shared or bookmarked.
 */
export function RangePicker({
  range,
  fromDay,
  toDay,
  groupId,
  groups,
  basePath = "/insights",
}: {
  range: RangeKey;
  fromDay: string;
  toDay: string;
  groupId?: string;
  groups: GroupOption[];
  basePath?: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [customOpen, setCustomOpen] = useState(range === "custom");
  const [from, setFrom] = useState(fromDay);
  const [to, setTo] = useState(toDay);

  function push(next: Record<string, string | undefined>) {
    const params = new URLSearchParams();
    const merged = { range, from: range === "custom" ? fromDay : undefined, to: range === "custom" ? toDay : undefined, groupId, ...next };
    for (const [key, value] of Object.entries(merged)) {
      if (value) params.set(key, value);
    }
    startTransition(() => router.push(`${basePath}?${params.toString()}`));
  }

  return (
    <div className={cn("w-full", pending && "opacity-70 transition-opacity")}>
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Insights date range">
        {RANGE_OPTIONS.filter((option) => option.key !== "custom").map((option) => (
          <button
            key={option.key}
            type="button"
            aria-pressed={range === option.key}
            onClick={() => {
              setCustomOpen(false);
              push({ range: option.key, from: undefined, to: undefined });
            }}
            className={cn(
              "h-8 rounded-full border px-3 text-[0.75rem] font-medium transition-colors",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green/30",
              range === option.key
                ? "border-green/30 bg-green-soft text-green-deep"
                : "border-line-strong bg-card text-ink-soft hover:bg-paper-deep",
            )}
          >
            {option.short}
          </button>
        ))}
        <button
          type="button"
          aria-expanded={customOpen}
          onClick={() => setCustomOpen((open) => !open)}
          className={cn(
            "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[0.75rem] font-medium transition-colors",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green/30",
            range === "custom"
              ? "border-green/30 bg-green-soft text-green-deep"
              : "border-line-strong bg-card text-ink-soft hover:bg-paper-deep",
          )}
        >
          <CalendarRange className="size-3.5" /> Custom
        </button>
      </div>

      {customOpen ? (
        <form
          className="mt-3 flex flex-wrap items-end gap-2 rounded-xl border border-line bg-card/70 p-3"
          onSubmit={(event) => {
            event.preventDefault();
            push({ range: "custom", from, to });
          }}
        >
          <label className="flex flex-col gap-1 text-[0.6875rem] uppercase tracking-[0.1em] text-muted">
            From
            <input
              type="date"
              value={from}
              max={to}
              onChange={(event) => setFrom(event.target.value)}
              className="h-9 rounded-lg border border-line-strong bg-card px-2 text-[0.8125rem] text-ink focus-visible:border-green focus-visible:outline-none"
              required
            />
          </label>
          <label className="flex flex-col gap-1 text-[0.6875rem] uppercase tracking-[0.1em] text-muted">
            To
            <input
              type="date"
              value={to}
              min={from}
              onChange={(event) => setTo(event.target.value)}
              className="h-9 rounded-lg border border-line-strong bg-card px-2 text-[0.8125rem] text-ink focus-visible:border-green focus-visible:outline-none"
              required
            />
          </label>
          <Button type="submit" size="sm" loading={pending}>
            Apply
          </Button>
        </form>
      ) : null}

      {groups.length > 0 ? (
        <label className="relative mt-3 flex items-center gap-2 text-[0.75rem] text-muted">
          <span className="sr-only">Group</span>
          <span className="relative inline-flex items-center">
            <select
              value={groupId ?? ""}
              onChange={(event) => push({ groupId: event.target.value || undefined })}
              className="h-8 appearance-none rounded-full border border-line-strong bg-card pl-3 pr-8 text-[0.75rem] text-ink-soft focus-visible:border-green focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green/20"
            >
              <option value="">All groups</option>
              {groups.map((group) => (
                <option key={group.id} value={group.id}>
                  {group.emoji} {group.name}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2.5 size-3 text-muted" aria-hidden="true" />
          </span>
          {pending ? <span className="text-[0.6875rem]">Updating…</span> : null}
        </label>
      ) : null}
    </div>
  );
}
