"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { RecurringDTO } from "@chipin/contracts";
import { CalendarClock, Pause, Play, Plus, RefreshCw, Repeat, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Switch } from "@/components/ui/switch";
import { describeError, redirectToLogin } from "@/components/insights/errors";
import { apiClient } from "@/lib/api-client";
import { categoryGlyph, type CategoryOption, type GroupWithMembers } from "@/components/insights/types";
import { formatDate, money, relativeTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { RecurringDialog } from "./recurring-dialog";

export function RecurringList({
  schedules,
  groups,
  categories,
  canCreate,
}: {
  schedules: RecurringDTO[];
  groups: GroupWithMembers[];
  categories: CategoryOption[];
  canCreate: boolean;
}) {
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<RecurringDTO | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function togglePause(schedule: RecurringDTO, paused: boolean) {
    setBusy(`pause-${schedule.id}`);
    try {
      await apiClient(`/recurring/${schedule.id}`, { method: "PATCH", body: { paused } });
      toast.success(paused ? "Schedule paused" : "Schedule resumed");
      router.refresh();
    } catch (error) {
      handle(error);
    } finally {
      setBusy(null);
    }
  }

  async function runNow(schedule: RecurringDTO) {
    setBusy(`run-${schedule.id}`);
    try {
      await apiClient(`/recurring/${schedule.id}/run-now`, { method: "POST" });
      toast.success(`“${schedule.description}” posted now`);
      router.refresh();
    } catch (error) {
      handle(error);
    } finally {
      setBusy(null);
    }
  }

  async function remove(schedule: RecurringDTO) {
    setBusy(`delete-${schedule.id}`);
    try {
      await apiClient(`/recurring/${schedule.id}`, { method: "DELETE" });
      toast.success("Schedule deleted");
      setDeleting(null);
      router.refresh();
    } catch (error) {
      handle(error);
    } finally {
      setBusy(null);
    }
  }

  function handle(error: unknown) {
    const detail = describeError(error);
    if (detail.unauthorized) return redirectToLogin();
    toast.error(detail.message);
  }

  const active = schedules.filter((schedule) => !schedule.paused);
  const paused = schedules.filter((schedule) => schedule.paused);

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <p className="text-[0.75rem] text-muted">
          {schedules.length === 0
            ? "No schedules yet"
            : `${active.length} running · ${paused.length} paused`}
        </p>
        {canCreate ? (
          <Button size="sm" onClick={() => setCreating(true)}>
            <Plus className="size-3.5" /> New schedule
          </Button>
        ) : null}
      </div>

      {schedules.length === 0 ? (
        <EmptyState
          icon={<Repeat className="size-6" />}
          title="Nothing repeating yet"
          description="Rent, internet, a weekly cleaner — set the schedule once and ChipIn posts the expense for you, in the split you chose."
          action={
            canCreate ? (
              <Button size="sm" onClick={() => setCreating(true)}>
                <Plus className="size-3.5" /> Create a schedule
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-3">
          {[...active, ...paused].map((schedule) => (
            <Card key={schedule.id} className={cn("p-4", schedule.paused && "bg-card/60")}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="truncate font-display text-xl leading-tight">{schedule.description}</h3>
                    {schedule.paused ? <Badge tone="neutral">paused</Badge> : null}
                    {schedule.endDate ? <Badge tone="outline">ends {formatDate(schedule.endDate, { month: "short", day: "numeric", year: "numeric" })}</Badge> : null}
                  </div>
                  <p className="mt-0.5 text-[0.75rem] text-muted">
                    {schedule.groupName ?? "No group"}
                    {schedule.category ? ` · ${categoryGlyph(schedule.category.icon)} ${schedule.category.name}` : ""}
                  </p>
                </div>
                <div className="text-right">
                  <p className="numeric text-[1.0625rem] font-medium">{money(schedule.amountMinor, schedule.currency)}</p>
                  <p className="text-[0.6875rem] text-muted">{schedule.scheduleLabel}</p>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
                <div className="flex items-center gap-1.5 text-[0.75rem] text-ink-soft">
                  <CalendarClock className="size-3.5 text-muted" />
                  {schedule.paused ? (
                    <span>Paused{schedule.lastRunAt ? ` · last ran ${relativeTime(schedule.lastRunAt)}` : ""}</span>
                  ) : (
                    <span>
                      Next {relativeTime(schedule.nextRunAt)} · <span className="text-muted">{formatDate(schedule.nextRunAt, { weekday: "short", month: "short", day: "numeric" })}</span>
                    </span>
                  )}
                </div>

                <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                  <label htmlFor={`pause-${schedule.id}`} className="flex items-center gap-2 text-[0.75rem] text-muted">
                    <Switch
                      id={`pause-${schedule.id}`}
                      checked={!schedule.paused}
                      disabled={busy === `pause-${schedule.id}`}
                      onCheckedChange={(checked) => togglePause(schedule, !checked)}
                    />
                    {schedule.paused ? (
                      <span className="inline-flex items-center gap-1"><Play className="size-3" /> paused</span>
                    ) : (
                      <span className="inline-flex items-center gap-1"><Pause className="size-3" /> running</span>
                    )}
                  </label>
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={busy === `run-${schedule.id}`}
                    onClick={() => runNow(schedule)}
                  >
                    <RefreshCw className="size-3.5" /> Run now
                  </Button>
                  <button
                    type="button"
                    onClick={() => setDeleting(schedule)}
                    className="inline-flex size-8 items-center justify-center rounded-lg text-muted transition-colors hover:bg-coral-soft hover:text-coral focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coral/30"
                    aria-label={`Delete schedule ${schedule.description}`}
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <RecurringDialog
        open={creating}
        onOpenChange={setCreating}
        groups={groups}
        categories={categories}
        onCreated={() => {
          toast.success("Schedule created");
          router.refresh();
        }}
      />

      <Dialog open={Boolean(deleting)} onOpenChange={(open) => { if (!open) setDeleting(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Delete “{deleting?.description}”?</DialogTitle>
            <DialogDescription>
              Past expenses stay exactly where they are. Only future runs stop.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setDeleting(null)}>Keep schedule</Button>
            <Button variant="danger" size="sm" loading={busy === `delete-${deleting?.id}`} onClick={() => deleting && remove(deleting)}>
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
