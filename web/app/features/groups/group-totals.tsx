import { ratesDateLabel } from "@chipin/core/date"
import {
  rangeFilters,
  TOTALS_LEGEND_I_PAID,
  TOTALS_LEGEND_MY_SHARE,
  TOTALS_NO_EXPENSES_TITLE,
  TOTALS_NO_SPENDING_TITLE,
  TOTALS_PRESETS,
  type TotalsPreset,
  totalsRange,
} from "@chipin/core/group-totals"
import { minorExponent } from "@chipin/core/money"
import { leftOutCurrenciesNote } from "@chipin/core/rate-hint"
import { sectionState } from "@chipin/core/section-error"
import { ChartPie } from "lucide-react"
import { useMemo, useState } from "react"
import type { TooltipContentProps } from "recharts"
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  Tooltip as RechartsTooltip,
  ResponsiveContainer,
  XAxis,
  YAxis,
} from "recharts"
import { CategoryIcon, categoryDefinition } from "~/components/category-icon"
import { EmptyState } from "~/components/empty-state"
import { Money } from "~/components/money"
import { SectionError } from "~/components/section-error"
import { Button } from "~/components/ui/button"
import { Skeleton } from "~/components/ui/skeleton"
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group"
import {
  useGetV1GroupsByGroupIdTotals,
  useGetV1Insights,
} from "~/generated/api/client"

import { percentOf, spentByCurrency } from "./group-balance"

export type GroupTotalsProps = {
  groupId: string
}

const CHART_COLORS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
  "var(--tint-food-ink)",
  "var(--tint-home-ink)",
  "var(--tint-transport-ink)",
  "var(--tint-travel-ink)",
  "var(--tint-life-ink)",
  "var(--tint-entertainment-ink)",
  "var(--tint-other-ink)",
]

const compactMoney = (amountMinor: number, currency: string) => {
  const exponent = minorExponent(currency)

  return new Intl.NumberFormat("en-US", {
    currency,
    currencyDisplay: "narrowSymbol",
    maximumFractionDigits: 1,
    notation: "compact",
    style: "currency",
  }).format(amountMinor / 10 ** exponent)
}

const niceTicks = (maxValue: number): number[] => {
  if (maxValue <= 0) {
    return [0]
  }
  const rough = maxValue / 4
  const magnitude = 10 ** Math.floor(Math.log10(rough))
  const normalized = rough / magnitude
  const stepFactor =
    normalized <= 1
      ? 1
      : normalized <= 2
        ? 2
        : normalized <= 2.5
          ? 2.5
          : normalized <= 5
            ? 5
            : 10
  const step = stepFactor * magnitude
  const count = Math.ceil(maxValue / step)
  return Array.from({ length: count + 1 }, (_, index) => index * step)
}

const monthLabel = (month: string, withYear = false) => {
  const match = /^(\d{4})-(\d{2})$/.exec(month)
  if (!match) {
    return month
  }

  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    year: withYear ? "numeric" : undefined,
  }).format(new Date(Number(match[1]), Number(match[2]) - 1, 1))
}

function ChartTooltip({
  active,
  currency,
  labels,
  payload,
}: TooltipContentProps & {
  currency: string
  labels?: Record<string, string>
}) {
  if (!active || !payload || payload.length === 0) {
    return null
  }

  return (
    <div className="rounded-lg border border-border bg-popover px-3 py-2 text-xs shadow-[0_18px_45px_-24px_oklch(0.22_0.01_75/0.45)]">
      <div className="grid gap-1">
        {payload.map((entry) => {
          const value = typeof entry.value === "number" ? entry.value : null
          if (value === null) {
            return null
          }

          const key = String(entry.dataKey ?? entry.name ?? "")
          const name = labels?.[key] ?? String(entry.name ?? "")

          return (
            <div
              className="flex items-baseline justify-between gap-4"
              key={key}
            >
              <span className="text-muted-foreground">{name}</span>
              <Money
                amountMinor={value}
                className="font-medium"
                currency={currency}
              />
            </div>
          )
        })}
      </div>
    </div>
  )
}

function TotalsSkeleton() {
  return (
    <div className="mt-4 grid gap-8 lg:grid-cols-2">
      {["category", "month"].map((key) => (
        <div key={key}>
          <Skeleton className="h-4 w-40" />
          <Skeleton className="mt-3 h-[200px] w-full" />
        </div>
      ))}
    </div>
  )
}

export function GroupTotals({ groupId }: GroupTotalsProps) {
  const [preset, setPreset] = useState<TotalsPreset>("this-month")
  const range = useMemo(
    () => rangeFilters(totalsRange(preset, new Date())),
    [preset]
  )

  const insightsQuery = useGetV1Insights({ group_id: groupId, ...range })
  const totalsQuery = useGetV1GroupsByGroupIdTotals(groupId, range)
  const allTimeQuery = useGetV1GroupsByGroupIdTotals(groupId, {})
  const allTimeTotals =
    allTimeQuery.data?.status === 200
      ? (allTimeQuery.data.data.totals ?? [])
      : []
  const allTimeHasSpend = spentByCurrency(allTimeTotals).some(
    (total) => total.amountMinor > 0
  )

  const rawInsights =
    insightsQuery.data?.status === 200 ? insightsQuery.data.data : null
  const totalsData =
    totalsQuery.data?.status === 200
      ? (totalsQuery.data.data.totals ?? [])
      : null
  const totalsSection = sectionState({
    data:
      rawInsights !== null && totalsData !== null
        ? { insights: rawInsights, totals: totalsData }
        : null,
    isPending: insightsQuery.isPending || totalsQuery.isPending,
    retry: () => {
      void insightsQuery.refetch()
      void totalsQuery.refetch()
    },
    retrying: insightsQuery.isFetching || totalsQuery.isFetching,
  })
  const insights =
    totalsSection.state === "ready" ? totalsSection.data.insights : null
  const totals =
    totalsSection.state === "ready" ? totalsSection.data.totals : []

  const spent = spentByCurrency(totals)
  const hasSpend = spent.some((total) => total.amountMinor > 0)

  const categoryData = insights
    ? (insights.by_category ?? [])
        .filter((entry) => entry.amount_minor > 0)
        .sort((left, right) => right.amount_minor - left.amount_minor)
        .map((entry, index) => ({
          amountMinor: entry.amount_minor,
          category: entry.category,
          color: CHART_COLORS[index % CHART_COLORS.length],
          label: categoryDefinition(entry.category).label,
          percent: percentOf(entry.amount_minor, insights.my_share_minor),
        }))
    : []

  const months = insights
    ? (insights.by_month ?? []).map((entry) => ({
        label: monthLabel(entry.month),
        month: entry.month,
        my_share_minor: entry.my_share_minor,
        paid_minor: entry.paid_minor,
      }))
    : []
  const monthData = months.filter(
    (entry) => entry.my_share_minor !== 0 || entry.paid_minor !== 0
  )
  const quietMonths = months.filter(
    (entry) => entry.my_share_minor === 0 && entry.paid_minor === 0
  )
  const leftOutNote = leftOutCurrenciesNote(insights?.left_out_currencies)

  return (
    <section className="min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-heading font-semibold text-lg tracking-tight">
          Totals
        </h2>
        <ToggleGroup
          className="grid w-full grid-cols-2 gap-1 sm:flex sm:w-fit"
          onValueChange={(value) => {
            const next = value[0]
            if (next) {
              setPreset(next as TotalsPreset)
            }
          }}
          value={[preset]}
        >
          {TOTALS_PRESETS.map((entry) => (
            <ToggleGroupItem
              className="min-h-11 w-full min-w-0 justify-center px-3 text-sm sm:min-h-8 sm:w-auto sm:shrink-0"
              key={entry.id}
              value={entry.id}
            >
              {entry.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>

      {totalsSection.state === "loading" ? (
        <TotalsSkeleton />
      ) : totalsSection.state === "failed" ? (
        <SectionError
          onRetry={totalsSection.retry}
          retrying={totalsSection.retrying}
          section="totals"
        />
      ) : !hasSpend && categoryData.length === 0 ? (
        <EmptyState
          action={
            allTimeHasSpend && preset !== "all-time" ? (
              <Button onClick={() => setPreset("all-time")} variant="outline">
                Show all time
              </Button>
            ) : undefined
          }
          description={
            allTimeHasSpend
              ? undefined
              : "Totals show up once this group adds expenses."
          }
          icon={ChartPie}
          title={
            allTimeHasSpend
              ? TOTALS_NO_SPENDING_TITLE
              : TOTALS_NO_EXPENSES_TITLE
          }
        />
      ) : (
        <>
          <div className="mt-2 grid gap-1 text-muted-foreground text-sm">
            {spent.map((total) => (
              <p key={total.currency}>
                Spent{" "}
                <Money
                  amountMinor={total.amountMinor}
                  className="font-medium text-foreground"
                  currency={total.currency}
                />{" "}
                (in {total.currency})
              </p>
            ))}
            <div>
              <p>
                {totalsSection.data.insights.rates_date
                  ? "Your estimated share "
                  : "Your share "}
                <Money
                  amountMinor={totalsSection.data.insights.my_share_minor}
                  className="font-medium text-foreground"
                  currency={totalsSection.data.insights.currency}
                />{" "}
                (in {totalsSection.data.insights.currency})
              </p>
              {totalsSection.data.insights.rates_date ? (
                <p className="text-xs">
                  At {ratesDateLabel(totalsSection.data.insights.rates_date)}{" "}
                  rates
                </p>
              ) : null}
            </div>
          </div>

          {leftOutNote ? (
            <p className="mt-1 text-muted-foreground text-xs">{leftOutNote}</p>
          ) : null}

          <div className="mt-5 grid min-w-0 gap-8 md:grid-cols-2">
            <section className="min-w-0">
              <h3 className="font-medium text-sm">
                Your share by category ({totalsSection.data.insights.currency})
              </h3>
              {categoryData.length === 0 ? (
                <p className="mt-2 text-muted-foreground text-sm">
                  No expenses in this range involve you.
                </p>
              ) : (
                <div className="mt-2 grid gap-4">
                  <div className="h-[180px]">
                    <ResponsiveContainer height="100%" width="100%">
                      <PieChart>
                        <Pie
                          data={categoryData}
                          dataKey="amountMinor"
                          innerRadius={48}
                          isAnimationActive={false}
                          nameKey="label"
                          outerRadius={78}
                          paddingAngle={2}
                          stroke="var(--card)"
                          strokeWidth={2}
                        >
                          {categoryData.map((entry) => (
                            <Cell fill={entry.color} key={entry.category} />
                          ))}
                        </Pie>
                        <RechartsTooltip
                          content={(props) => (
                            <ChartTooltip
                              {...props}
                              currency={totalsSection.data.insights.currency}
                            />
                          )}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <ul className="grid gap-1.5">
                    {categoryData.map((entry) => (
                      <li
                        className="flex items-center gap-2"
                        key={entry.category}
                      >
                        <CategoryIcon category={entry.category} size="sm" />
                        <span className="min-w-0 flex-1 truncate text-sm">
                          {entry.label}
                        </span>
                        <Money
                          amountMinor={entry.amountMinor}
                          className="text-sm"
                          currency={totalsSection.data.insights.currency}
                          tone="muted"
                        />
                        <span className="w-10 text-right text-muted-foreground text-xs tabular-nums">
                          {Math.round(entry.percent)}%
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>

            <section className="min-w-0">
              <h3 className="font-medium text-sm">
                Your share by month ({totalsSection.data.insights.currency})
              </h3>
              {monthData.length === 0 ? (
                <p className="mt-2 text-muted-foreground text-sm">
                  No share or amount paid in this range.
                </p>
              ) : (
                <>
                  <div className="mt-2 mb-2 flex items-center gap-3 text-muted-foreground text-xs">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="size-2 rounded-sm bg-[var(--chart-1)]" />
                      {TOTALS_LEGEND_MY_SHARE}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="size-2 rounded-sm bg-[var(--chart-2)]" />
                      {TOTALS_LEGEND_I_PAID}
                    </span>
                  </div>
                  <div className="h-[200px] font-mono [&_.recharts-cartesian-axis-tick-value]:fill-muted-foreground [&_.recharts-cartesian-axis-tick-value]:text-xs">
                    <ResponsiveContainer height="100%" width="100%">
                      <BarChart
                        accessibilityLayer
                        data={monthData}
                        margin={{ bottom: 4, left: 0, right: 4, top: 4 }}
                      >
                        <CartesianGrid
                          stroke="var(--border)"
                          strokeDasharray="4 4"
                          vertical={false}
                        />
                        <XAxis
                          axisLine={false}
                          dataKey="label"
                          tickLine={false}
                          tickMargin={8}
                        />
                        <YAxis
                          axisLine={false}
                          domain={[0, "dataMax"]}
                          tickFormatter={(value) =>
                            compactMoney(
                              Number(value),
                              totalsSection.data.insights.currency
                            )
                          }
                          ticks={niceTicks(
                            Math.max(
                              ...monthData.flatMap((entry) => [
                                entry.my_share_minor,
                                entry.paid_minor,
                              ]),
                              0
                            )
                          )}
                          tickLine={false}
                          tickMargin={6}
                          width={56}
                        />
                        <RechartsTooltip
                          content={(props) => (
                            <ChartTooltip
                              {...props}
                              currency={totalsSection.data.insights.currency}
                              labels={{
                                my_share_minor: "My share",
                                paid_minor: "I paid",
                              }}
                            />
                          )}
                        />
                        <Bar
                          dataKey="my_share_minor"
                          fill="var(--chart-1)"
                          isAnimationActive={false}
                          name="My share"
                          radius={[4, 4, 0, 0]}
                        />
                        <Bar
                          dataKey="paid_minor"
                          fill="var(--chart-2)"
                          isAnimationActive={false}
                          name="I paid"
                          radius={[4, 4, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </>
              )}
              {quietMonths.length > 0 ? (
                <details className="mt-3 text-muted-foreground text-sm">
                  <summary className="min-h-11 cursor-pointer py-3">
                    Show months with zero share and zero paid
                  </summary>
                  <ul className="grid gap-1 pl-5">
                    {quietMonths.map((entry) => (
                      <li key={entry.month}>{monthLabel(entry.month, true)}</li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </section>
          </div>
        </>
      )}
    </section>
  )
}
