import Link from "next/link";
import { redirect } from "next/navigation";
import type { GroupSummaryDTO, InsightsDTO } from "@chipin/contracts";
import { ArrowDownRight, ArrowUpRight, Info, LineChart, Minus } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { CategoryDonut } from "@/components/insights/category-donut";
import { LockedChart, ProGate } from "@/components/insights/pro-gate";
import { RangePicker } from "@/components/insights/range-picker";
import { RankedBars } from "@/components/insights/ranked-bars";
import { TrendChart } from "@/components/insights/trend-chart";
import { categoryGlyph, chartColor, type GroupOption } from "@/components/insights/types";
import { resolveRange } from "@/components/insights/range";
import { ApiRequestError, apiFetch, errorMessage } from "@/lib/api";
import { formatDate, money, monthLabel } from "@/lib/format";
import { requireSession } from "@/lib/session";

export const metadata = { title: "Insights" };

type SearchParams = Record<string, string | string[] | undefined>;

function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function InsightsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { user } = await requireSession();
  const params = await searchParams;

  const range = resolveRange(one(params.range), one(params.from), one(params.to));
  const groupId = one(params.group);

  let groups: GroupSummaryDTO[] = [];
  try {
    groups = await apiFetch<GroupSummaryDTO[]>("/groups");
  } catch {
    groups = [];
  }
  const groupOptions: GroupOption[] = groups
    .filter((group) => !group.archivedAt)
    .map((group) => ({ id: group.id, name: group.name, emoji: group.emoji, currency: group.currency }));

  const isPro = user.plan === "pro";
  let insights: InsightsDTO | null = null;
  let unavailable: string | null = null;
  let locked = !isPro;

  if (isPro) {
    try {
      insights = await apiFetch<InsightsDTO>("/insights", {
        query: { from: range.from, to: range.to, groupId: groupId ?? undefined },
      });
    } catch (error) {
      if (error instanceof ApiRequestError && (error.status === 401 || error.code === "unauthorized")) redirect("/login");
      if (error instanceof ApiRequestError && (error.status === 402 || error.code === "pro_required")) locked = true;
      else unavailable = errorMessage(error);
    }
  }

  const scopeLabel = groupOptions.find((group) => group.id === groupId)?.name ?? "All groups";
  // Windows start at 00:00Z, so render them in UTC — otherwise a Rome timezone shifts the label a day back.
  const periodLabel = insights
    ? `${formatDate(insights.from, { timeZone: "UTC" })} – ${formatDate(insights.to, { timeZone: "UTC" })}`
    : `${formatDate(`${range.fromDay}T12:00:00.000Z`, { timeZone: "UTC" })} – ${formatDate(`${range.toDay}T12:00:00.000Z`, { timeZone: "UTC" })}`;

  return (
    <div className="animate-rise">
      <PageHeader
        eyebrow="Pro analytics"
        title="Insights"
        subtitle="Where the money went — by category, month, group and person. Every figure converts into your default currency."
      />

      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <RangePicker
          range={range.key}
          fromDay={range.fromDay}
          toDay={range.toDay}
          groupId={groupId}
          groups={groupOptions}
        />
        <p className="shrink-0 text-[0.6875rem] uppercase tracking-[0.12em] text-muted sm:pt-1.5">
          {scopeLabel} · {periodLabel}
        </p>
      </div>

      {locked ? (
        <>
          <ProGate
            className="mb-5"
            title="Insights are a Pro surface"
            description="Unlock the full picture: category split, monthly trend, group and member breakdowns, top expenses and pacing. Your numbers appear the moment Pro is active."
            perks={["Category donut", "Monthly trend", "Group + member splits", "Top expenses", "Average per day"]}
          />
          <LockedLayout />
        </>
      ) : unavailable ? (
        <EmptyState
          icon={<LineChart className="size-6" />}
          title="Insights aren't available yet"
          description={`The analytics endpoint answered with: ${unavailable}. This page is wired to GET /api/insights and will fill in as soon as it ships.`}
        />
      ) : insights ? (
        <InsightsBody insights={insights} rangeKey={range.key} />
      ) : (
        <LockedLayout />
      )}
    </div>
  );
}

function deltaTone(deltaPct: number): "coral" | "green" | "neutral" {
  if (deltaPct > 0.5) return "coral";
  if (deltaPct < -0.5) return "green";
  return "neutral";
}

function InsightsBody({ insights, rangeKey }: { insights: InsightsDTO; rangeKey: string }) {
  const currency = insights.currency;
  const delta = insights.deltaPct;
  const comparisonLabel = rangeKey === "this-month" || rangeKey === "last-month" ? "month over month" : "vs previous period";
  const biggestMonth = [...insights.byMonth].sort((a, b) => b.amountMinor - a.amountMinor)[0];
  const slices = insights.byCategory.slice(0, 8).map((entry, index) => ({
    key: entry.category?.id ?? "uncategorised",
    label: entry.category ? `${categoryGlyph(entry.category.icon)} ${entry.category.name}` : "Uncategorised",
    amountMinor: entry.amountMinor,
    share: entry.share,
    color: chartColor(index, entry.category?.color),
  }));
  const groupBars = insights.byGroup.slice(0, 6).map((group) => ({
    key: group.groupId,
    label: group.name,
    emoji: group.emoji,
    amountMinor: group.amountMinor,
  }));
  const memberBars = insights.byMember.slice(0, 6).map((member) => ({
    key: member.memberId,
    label: member.name,
    color: member.avatarColor,
    amountMinor: member.amountMinor,
  }));

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="grain relative overflow-hidden p-5 sm:p-6 lg:col-span-2">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-[0.6875rem] uppercase tracking-[0.16em] text-muted">Total spent</p>
              <p className="numeric mt-2 font-display text-[clamp(2.5rem,7vw,3.75rem)] leading-none">
                {money(insights.totalMinor, currency)}
              </p>
            </div>
            <div className="text-right">
              {delta === null ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-paper-deep px-2.5 py-1 text-[0.6875rem] font-semibold text-muted">
                  <Minus className="size-3" /> no prior data
                </span>
              ) : (
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[0.6875rem] font-semibold ${
                    deltaTone(delta) === "coral"
                      ? "bg-coral-soft text-coral"
                      : deltaTone(delta) === "green"
                        ? "bg-green-soft text-green-deep"
                        : "bg-paper-deep text-muted"
                  }`}
                >
                  {delta > 0 ? <ArrowUpRight className="size-3" /> : delta < 0 ? <ArrowDownRight className="size-3" /> : <Minus className="size-3" />}
                  {delta > 0 ? "+" : ""}
                  {delta.toFixed(1)}%
                </span>
              )}
              <p className="mt-1 text-[0.6875rem] text-muted">{comparisonLabel}</p>
            </div>
          </div>

          <dl className="mt-6 grid grid-cols-2 gap-4 border-t border-line pt-4 sm:grid-cols-4">
            <div>
              <dt className="text-[0.625rem] uppercase tracking-[0.14em] text-muted">Average / day</dt>
              <dd className="numeric mt-1 text-[1.0625rem]">{money(insights.averagePerDayMinor, currency)}</dd>
            </div>
            <div>
              <dt className="text-[0.625rem] uppercase tracking-[0.14em] text-muted">Expenses</dt>
              <dd className="numeric mt-1 text-[1.0625rem]">{insights.count}</dd>
            </div>
            <div>
              <dt className="text-[0.625rem] uppercase tracking-[0.14em] text-muted">Previous</dt>
              <dd className="numeric mt-1 text-[1.0625rem] text-muted">{money(insights.previousTotalMinor, currency)}</dd>
            </div>
            <div>
              <dt className="text-[0.625rem] uppercase tracking-[0.14em] text-muted">Biggest month</dt>
              <dd className="numeric mt-1 text-[1.0625rem]">
                {biggestMonth ? money(biggestMonth.amountMinor, currency) : "—"}
                {biggestMonth ? <span className="ml-1 text-[0.6875rem] text-muted">{monthLabel(biggestMonth.month)}</span> : null}
              </dd>
            </div>
          </dl>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-[0.95rem] font-semibold">Ledger facts</h2>
            <Badge tone="green">Pro</Badge>
          </div>
          <ul className="mt-4 space-y-3 text-[0.8125rem]">
            <Fact label="Groups with spend" value={String(insights.byGroup.length)} />
            <Fact label="Categories used" value={String(insights.byCategory.length)} />
            <Fact label="People who paid" value={String(insights.byMember.length)} />
            <Fact label="Months covered" value={String(insights.byMonth.length)} />
          </ul>
          <p className="mt-4 flex items-start gap-1.5 text-[0.6875rem] leading-relaxed text-muted">
            <Info className="mt-0.5 size-3 shrink-0" />
            Totals include every expense you can see, converted at the stored FX rate.
          </p>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <div className="mb-4 flex items-baseline justify-between gap-3">
            <h2 className="text-[0.95rem] font-semibold">By category</h2>
            <p className="text-[0.6875rem] uppercase tracking-[0.12em] text-muted">share of spend</p>
          </div>
          <CategoryDonut slices={slices} totalMinor={insights.totalMinor} currency={currency} caption="Spent" />
        </Card>
        <Card className="p-5">
          <h2 className="mb-4 text-[0.95rem] font-semibold">By group</h2>
          <RankedBars items={groupBars} currency={currency} emptyLabel="No group spending in this range." />
        </Card>
      </div>

      <Card className="p-5">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[0.95rem] font-semibold">Monthly trend</h2>
          <p className="text-[0.6875rem] uppercase tracking-[0.12em] text-muted">net spend per month</p>
        </div>
        <TrendChart points={insights.byMonth} currency={currency} />
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="text-[0.95rem] font-semibold">By member</h2>
          <p className="mb-4 text-[0.6875rem] text-muted">Who actually paid in this range.</p>
          <RankedBars items={memberBars} currency={currency} emptyLabel="No payers in this range." />
        </Card>
        <Card className="p-5">
          <h2 className="text-[0.95rem] font-semibold">Top expenses</h2>
          <p className="mb-4 text-[0.6875rem] text-muted">The largest single entries, highest first.</p>
          {insights.topExpenses.length === 0 ? (
            <p className="py-6 text-center text-[0.8125rem] text-muted">No expenses in this range.</p>
          ) : (
            <ol className="divide-y divide-line">
              {insights.topExpenses.map((expense, index) => (
                <li key={expense.id} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                  <span className="numeric w-4 shrink-0 text-[0.6875rem] text-muted">{index + 1}</span>
                  <div className="min-w-0 flex-1">
                    <Link href={`/expenses/${expense.id}`} className="block truncate text-[0.8125rem] font-medium hover:underline">
                      {expense.category ? <span aria-hidden="true">{categoryGlyph(expense.category.icon)} </span> : null}
                      {expense.description}
                    </Link>
                    <p className="truncate text-[0.6875rem] text-muted">
                      {expense.groupName ?? "No group"} · {formatDate(expense.spentAt)}
                    </p>
                  </div>
                  <span className="numeric shrink-0 text-[0.8125rem]">{money(expense.amountMinor, expense.currency)}</span>
                </li>
              ))}
            </ol>
          )}
        </Card>
      </div>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <li className="flex items-baseline justify-between gap-3 border-b border-line pb-2 last:border-0 last:pb-0">
      <span className="text-muted">{label}</span>
      <span className="numeric font-medium">{value}</span>
    </li>
  );
}

/** The locked layout keeps the real page's geometry so the upgrade feels like a key, not a wall. */
function LockedLayout() {
  return (
    <div className="space-y-4" aria-hidden="false">
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="grain p-5 sm:p-6 lg:col-span-2">
          <p className="text-[0.6875rem] uppercase tracking-[0.16em] text-muted">Total spent</p>
          <p className="numeric mt-2 font-display text-[clamp(2.5rem,7vw,3.75rem)] leading-none text-muted">—</p>
          <dl className="mt-6 grid grid-cols-2 gap-4 border-t border-line pt-4 sm:grid-cols-4">
            {["Average / day", "Expenses", "Previous", "Biggest month"].map((label) => (
              <div key={label}>
                <dt className="text-[0.625rem] uppercase tracking-[0.14em] text-muted">{label}</dt>
                <dd className="numeric mt-1 text-[1.0625rem] text-muted">—</dd>
              </div>
            ))}
          </dl>
        </Card>
        <Card className="p-5">
          <h2 className="text-[0.95rem] font-semibold">Ledger facts</h2>
          <ul className="mt-4 space-y-3">
            {["Groups with spend", "Categories used", "People who paid", "Months covered"].map((label) => (
              <li key={label} className="flex items-baseline justify-between gap-3 border-b border-line pb-2 text-[0.8125rem] last:border-0">
                <span className="text-muted">{label}</span>
                <span className="text-muted">—</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <h2 className="mb-4 text-[0.95rem] font-semibold">By category</h2>
          <LockedChart label="Category split" className="h-[188px]" />
        </Card>
        <Card className="p-5">
          <h2 className="mb-4 text-[0.95rem] font-semibold">By group</h2>
          <LockedChart label="Group split" className="h-[188px]" />
        </Card>
      </div>

      <Card className="p-5">
        <h2 className="mb-4 text-[0.95rem] font-semibold">Monthly trend</h2>
        <LockedChart label="Monthly trend" className="h-[200px]" />
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="mb-4 text-[0.95rem] font-semibold">By member</h2>
          <LockedChart label="Member split" className="h-[188px]" />
        </Card>
        <Card className="p-5">
          <h2 className="mb-4 text-[0.95rem] font-semibold">Top expenses</h2>
          <LockedChart label="Top expenses" className="h-[188px]" />
        </Card>
      </div>
    </div>
  );
}
