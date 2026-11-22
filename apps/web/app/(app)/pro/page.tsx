import Link from "next/link";
import type { Entitlements } from "@chipin/contracts";
import { ArrowUpRight, Bot, Check, Minus, Sparkles } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { requireSession } from "@/lib/session";
import { cn } from "@/lib/utils";
import { PlanSwitch } from "./_components/plan-switch";

export const metadata = { title: "Pro" };

const PERK_GROUPS: { title: string; perks: string[] }[] = [
  {
    title: "Money",
    perks: ["Multiple currencies with stored FX rates", "Receipt attachments and itemizing", "Custom categories with colour and icon"],
  },
  {
    title: "Insight",
    perks: ["Charts: category, month, group, member", "Budgets with pace tracking", "Top expenses and average per day"],
  },
  {
    title: "Automation",
    perks: ["Recurring expenses, paused or running", "Settle-up reminders and digests", "CSV + full account export", "Saved searches"],
  },
  {
    title: "Agents",
    perks: ["MCP over Streamable HTTP at /mcp", "auth.md claim ceremony", "Scoped bearer tokens you can revoke"],
  },
];

const ROWS: { label: string; free: (entitlements: Entitlements) => string; pro: string; feature?: keyof Entitlements["limits"] }[] = [
  { label: "Groups", free: (e) => formatLimit(e.limits.maxGroups), pro: "Unlimited" },
  { label: "Expenses per day", free: (e) => formatLimit(e.limits.dailyExpenseLimit), pro: "Unlimited" },
  { label: "People per group", free: (e) => formatLimit(e.limits.maxMembersPerGroup), pro: "Any size" },
  { label: "Charts & insights", free: () => "—", pro: "Included", feature: "canUseCharts" },
  { label: "Budgets & pace", free: () => "—", pro: "Included", feature: "canUseBudgets" },
  { label: "Recurring expenses", free: () => "—", pro: "Included", feature: "canUseRecurring" },
  { label: "Multi-currency", free: () => "—", pro: "Included", feature: "canUseMultiCurrency" },
  { label: "Attachments", free: () => "—", pro: "Included", feature: "canUseAttachments" },
  { label: "Custom categories", free: () => "—", pro: "Included", feature: "canUseCustomCategories" },
  { label: "Saved searches", free: () => "—", pro: "Included", feature: "canUseSavedSearches" },
  { label: "Reminders & digests", free: () => "—", pro: "Included", feature: "canUseReminders" },
  { label: "CSV + account export", free: () => "—", pro: "Included", feature: "canExport" },
];

function formatLimit(value: number): string {
  return value >= 1000 ? "Unlimited" : String(value);
}

export default async function ProPage() {
  const { user, entitlements } = await requireSession();
  const isPro = user.plan === "pro";

  return (
    <div className="animate-rise">
      <PageHeader
        eyebrow="Plan"
        title="ChipIn Pro"
        subtitle="Every screen on this site is already built. Pro is the switch that removes the caps and turns the analytics on."
        actions={<Badge tone={isPro ? "green" : "amber"}>{isPro ? "Pro active" : "Free plan"}</Badge>}
      />

      <div className="grid gap-4 lg:grid-cols-[1.35fr_1fr]">
        <Card className="grain p-6 sm:p-7">
          <p className="text-[0.6875rem] uppercase tracking-[0.16em] text-muted">One plan, everything on</p>
          <h2 className="mt-2 font-display text-[clamp(2rem,4.5vw,2.9rem)] leading-[1.02]">
            The whole product, <span className="italic">without the counting.</span>
          </h2>
          <p className="mt-3 max-w-prose text-[0.875rem] text-ink-soft/85">
            Free accounts get the full ledger with daily and group caps. Pro lifts them and unlocks the parts that need computing:
            charts, budgets, schedules, FX, exports and agents.
          </p>

          <div className="mt-6 grid gap-x-6 gap-y-3 sm:grid-cols-2">
            {PERK_GROUPS.map((group) => (
              <div key={group.title}>
                <p className="text-[0.625rem] uppercase tracking-[0.14em] text-muted">{group.title}</p>
                <ul className="mt-1.5 space-y-1">
                  {group.perks.map((perk) => (
                    <li key={perk} className="flex items-start gap-1.5 text-[0.8125rem] text-ink-soft">
                      <Check className="mt-0.5 size-3.5 shrink-0 text-green" /> {perk}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </Card>

        <Card className="flex flex-col justify-between p-6">
          <div>
            <div className="flex items-baseline justify-between">
              <p className="text-[0.6875rem] uppercase tracking-[0.14em] text-muted">Monthly</p>
              <Badge tone={isPro ? "green" : "outline"}>{isPro ? "active" : "no card needed"}</Badge>
            </div>
            <p className="numeric mt-2 font-display text-5xl leading-none">
              $4<span className="text-2xl">.99</span>
            </p>
            <p className="mt-1 text-[0.75rem] text-muted">per month · cancel whenever · no ads, no data selling</p>

            <div className="mt-5 rounded-xl border border-line bg-paper/50 p-3">
              <p className="text-[0.625rem] uppercase tracking-[0.12em] text-muted">Your limits right now</p>
              <dl className="mt-1.5 space-y-1 text-[0.8125rem]">
                <div className="flex justify-between"><dt className="text-muted">Groups</dt><dd className="numeric">{formatLimit(entitlements.limits.maxGroups)}</dd></div>
                <div className="flex justify-between"><dt className="text-muted">Expenses / day</dt><dd className="numeric">{formatLimit(entitlements.limits.dailyExpenseLimit)}</dd></div>
                <div className="flex justify-between"><dt className="text-muted">People / group</dt><dd className="numeric">{formatLimit(entitlements.limits.maxMembersPerGroup)}</dd></div>
              </dl>
            </div>
          </div>

          <div className="mt-6">
            <PlanSwitch isPro={isPro} />
            <p className="mt-2 text-center text-[0.6875rem] text-muted">
              {isPro ? "Manage or downgrade any time in Settings → Plan." : "Activation is instant in this build — POST /api/me/plan, no payment provider yet."}
            </p>
          </div>
        </Card>
      </div>

      {/* Free users get the side-by-side comparison; Pro users get their real limits without a duplicated column. */}
      <Card className="mt-4 overflow-hidden">
        <div
          className={cn(
            "grid items-baseline gap-2 border-b border-line bg-paper/50 px-4 py-2.5 text-[0.625rem] uppercase tracking-[0.12em] text-muted sm:px-5",
            isPro ? "grid-cols-[1.6fr_1fr]" : "grid-cols-[1.4fr_0.8fr_0.8fr]",
          )}
        >
          <span>Feature</span>
          <span className="text-right">Your plan ({user.plan})</span>
          {isPro ? null : <span className="text-right text-amber">Pro</span>}
        </div>
        <ul className="divide-y divide-line">
          {ROWS.map((row) => {
            const included = row.feature ? Boolean(entitlements.limits[row.feature]) : true;
            return (
              <li
                key={row.label}
                className={cn(
                  "grid items-center gap-2 px-4 py-2.5 text-[0.8125rem] sm:px-5",
                  isPro ? "grid-cols-[1.6fr_1fr]" : "grid-cols-[1.4fr_0.8fr_0.8fr]",
                )}
              >
                <span className="min-w-0 truncate text-ink-soft">{row.label}</span>
                <span className="numeric flex items-center justify-end gap-1 text-right text-muted">
                  {row.feature && !included ? <Minus className="size-3" /> : null}
                  {row.feature && included ? <Check className="size-3 text-green" /> : null}
                  {row.feature ? (included ? "Included" : "—") : row.free(entitlements)}
                </span>
                {isPro ? null : (
                  <span className="flex items-center justify-end gap-1 text-right font-medium">
                    <Check className="size-3 text-green" /> {row.pro}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
        <p className="border-t border-line px-4 py-2.5 text-[0.6875rem] text-muted sm:px-5">
          {isPro
            ? "Every value here comes from the entitlement limits in your session — the same numbers the API enforces."
            : "“Your plan” values come from the entitlement limits in your session. Pro lifts every cap the API enforces."}
        </p>
      </Card>

      <Card className="mt-4 border-green/25 bg-green-soft/25 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2">
            <Bot className="mt-0.5 size-5 text-green-deep" />
            <div>
              <h2 className="text-[0.95rem] font-semibold">Included for agents</h2>
              <p className="mt-0.5 max-w-prose text-[0.8125rem] text-ink-soft/85">
                Pro is scoped for MCP: agents register at <code className="numeric">/agent/identity</code>, show you a six-digit code,
                and only get a bearer token once you confirm it. <code className="numeric">chipin.read</code> starts anonymous;
                claiming adds <code className="numeric">chipin.write</code> and <code className="numeric">chipin.profile</code>.
                Every agent write is audited, and revocation is one click.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/settings/agents" className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-ink px-3 text-[0.8125rem] font-medium text-paper hover:bg-green-deep">
              Agent access <ArrowUpRight className="size-3.5" />
            </Link>
            <Link href="/auth.md" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line-strong bg-card px-3 text-[0.8125rem] font-medium hover:bg-paper-deep">
              Read auth.md
            </Link>
          </div>
        </div>
        <p className="mt-3 flex items-center gap-1.5 text-[0.6875rem] text-muted">
          <Sparkles className="size-3 text-amber" /> Agent access is on both plans; Pro removes the ledger caps agents hit when writing.
        </p>
      </Card>
    </div>
  );
}
