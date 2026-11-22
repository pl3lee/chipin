"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Entitlements, UserDTO } from "@chipin/contracts";
import { ArrowUpRight, Check, Minus, Sparkles } from "lucide-react";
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
import { Progress } from "@/components/ui/progress";
import { describeError, redirectToLogin } from "@/components/insights/errors";
import { apiClient } from "@/lib/api-client";
import { formatDate } from "@/lib/format";

const FEATURES: { key: keyof Entitlements["limits"]; label: string }[] = [
  { key: "canUseCharts", label: "Insights & charts" },
  { key: "canUseBudgets", label: "Budgets" },
  { key: "canUseRecurring", label: "Recurring expenses" },
  { key: "canUseMultiCurrency", label: "Multiple currencies" },
  { key: "canUseAttachments", label: "Receipt attachments" },
  { key: "canUseCustomCategories", label: "Custom categories" },
  { key: "canExport", label: "CSV & account export" },
  { key: "canUseReminders", label: "Reminders & nudges" },
  { key: "canUseSavedSearches", label: "Saved searches" },
];

function limit(value: number): string {
  return value >= 1000 ? "Unlimited" : String(value);
}

export function PlanPanel({ user, entitlements }: { user: UserDTO; entitlements: Entitlements }) {
  const router = useRouter();
  const [pending, setPending] = useState<"pro" | "free" | null>(null);
  const [confirmDowngrade, setConfirmDowngrade] = useState(false);
  const isPro = user.plan === "pro";

  async function setPlan(plan: "pro" | "free") {
    setPending(plan);
    try {
      await apiClient("/me/plan", { method: "POST", body: { plan } });
      toast.success(plan === "pro" ? "Pro is active. Every feature is on." : "Back on the free plan");
      setConfirmDowngrade(false);
      router.refresh();
    } catch (error) {
      const detail = describeError(error);
      if (detail.unauthorized) return redirectToLogin();
      toast.error(detail.message);
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="space-y-4">
      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-[0.95rem] font-semibold">Plan</h2>
            <p className="text-[0.75rem] text-muted">
              {isPro
                ? `Pro since ${user.proSince ? formatDate(user.proSince, { month: "long", day: "numeric", year: "numeric" }) : "activation"}`
                : "Free plan — the limits are the only difference."}
            </p>
          </div>
          <Badge tone={isPro ? "green" : "amber"}>{isPro ? "Pro" : "Free"}</Badge>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <Usage label="Groups" used={entitlements.usage.groups} total={entitlements.limits.maxGroups} />
          <Usage label="Expenses today" used={entitlements.usage.expensesToday} total={entitlements.limits.dailyExpenseLimit} />
          <Usage label="Members / group" used={0} total={entitlements.limits.maxMembersPerGroup} hideUsed />
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {isPro ? (
            <Button variant="secondary" size="sm" onClick={() => setConfirmDowngrade(true)} loading={pending === "free"}>
              Switch to Free
            </Button>
          ) : (
            <Button size="sm" onClick={() => setPlan("pro")} loading={pending === "pro"}>
              <Sparkles className="size-3.5" /> Activate Pro
            </Button>
          )}
          <Button asChild variant="ghost" size="sm">
            <Link href="/pro">Compare plans <ArrowUpRight className="size-3.5" /></Link>
          </Button>
          <p className="text-[0.6875rem] text-muted">
            {isPro ? "Downgrading keeps every expense; Pro surfaces lock." : "No payment provider in this build — activation is instant."}
          </p>
        </div>
      </Card>

      <Card className="p-5">
        <h3 className="text-[0.95rem] font-semibold">What this plan includes</h3>
        <ul className="mt-3 grid gap-1.5 sm:grid-cols-2">
          {FEATURES.map((feature) => {
            const enabled = Boolean(entitlements.limits[feature.key]);
            return (
              <li key={feature.key} className="flex items-center gap-2 text-[0.8125rem]">
                {enabled ? (
                  <Check className="size-3.5 shrink-0 text-green" />
                ) : (
                  <Minus className="size-3.5 shrink-0 text-muted" />
                )}
                <span className={enabled ? "text-ink-soft" : "text-muted"}>{feature.label}</span>
                {!enabled ? <span className="text-[0.625rem] uppercase tracking-[0.08em] text-amber">Pro</span> : null}
              </li>
            );
          })}
        </ul>
      </Card>

      <Dialog open={confirmDowngrade} onOpenChange={setConfirmDowngrade}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Switch back to Free?</DialogTitle>
            <DialogDescription>
              Nothing is deleted. Charts, budgets, recurring schedules, exports and saved searches lock until Pro is active again.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setConfirmDowngrade(false)}>Stay on Pro</Button>
            <Button variant="danger" size="sm" loading={pending === "free"} onClick={() => setPlan("free")}>Downgrade</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Usage({ label, used, total, hideUsed }: { label: string; used: number; total: number; hideUsed?: boolean }) {
  const percent = total > 0 ? Math.min(100, (used / total) * 100) : 0;
  return (
    <div className="rounded-xl border border-line bg-paper/50 p-3">
      <p className="text-[0.625rem] uppercase tracking-[0.12em] text-muted">{label}</p>
      <p className="numeric mt-1 text-[0.9375rem]">
        {hideUsed ? limit(total) : <>{used} <span className="text-[0.75rem] text-muted">/ {limit(total)}</span></>}
      </p>
      {!hideUsed ? <Progress value={percent} tone={percent > 90 ? "amber" : "green"} className="mt-2 h-1.5" /> : null}
    </div>
  );
}
