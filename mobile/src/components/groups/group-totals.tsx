import { ratesDateLabel } from "@chipin/core/date"
import {
  rangeFilters,
  TOTALS_LEGEND_I_PAID,
  TOTALS_LEGEND_MY_SHARE,
  TOTALS_NO_SPENDING_TITLE,
  TOTALS_PRESETS,
  type TotalsPreset,
  totalsRange,
} from "@chipin/core/group-totals"
import { leftOutCurrenciesNote } from "@chipin/core/rate-hint"
import { sectionState } from "@chipin/core/section-error"
import { useMemo, useState } from "react"
import { View } from "react-native"

import { CategoryIcon } from "@/components/category-icon"
import { Money } from "@/components/money"
import { SectionError } from "@/components/section-error"
import { SectionLabel, SectionLabelSkeleton } from "@/components/section-label"
import { SkeletonBlock, SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { TextLink } from "@/components/text-link"
import {
  useGetV1Categories,
  useGetV1GroupsByGroupIdTotals,
  useGetV1Insights,
} from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { percentOf } from "@/lib/group-debts"
import { spentByCurrency } from "@/lib/group-totals"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"
import { radii } from "@/theme/tokens"

import { Segmented, SegmentedSkeleton } from "./segmented"

const MONTH_PATTERN = /^(\d{4})-(\d{2})$/

export const TOTALS_GAP = 12

const LIST_GAP = 8
const CATEGORY_LINE = {
  alignItems: "center",
  flexDirection: "row",
  gap: 10,
} as const
const CATEGORY_ICON_SIZE = 28
const PERCENT_WIDTH = 42

const monthFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  timeZone: "UTC",
  year: "numeric",
})

const monthLabel = (month: string): string => {
  const match = MONTH_PATTERN.exec(month)
  if (!match) {
    return month
  }

  return monthFormatter.format(
    new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1))
  )
}

export function GroupTotals({
  compact = false,
  groupId,
}: {
  compact?: boolean
  groupId: string
}) {
  const [preset, setPreset] = useState<TotalsPreset>("this-month")
  const [showQuietMonths, setShowQuietMonths] = useState(false)
  const range = useMemo(
    () => rangeFilters(totalsRange(preset, new Date())),
    [preset]
  )

  const subscribed = useScreenSubscribed()
  const insightsQuery = useGetV1Insights(
    { group_id: groupId, ...range },
    { query: { subscribed } }
  )
  const totalsQuery = useGetV1GroupsByGroupIdTotals(groupId, range, {
    query: { subscribed },
  })
  const categoriesQuery = useGetV1Categories({ query: { subscribed } })

  const rawInsights = successData(insightsQuery.data?.data)
  const rawTotals = successData(totalsQuery.data?.data)
  const labels = new Map(
    (successData(categoriesQuery.data?.data)?.categories ?? []).map(
      (category) => [category.id, category.label]
    )
  )

  const totalsSection = sectionState({
    data:
      rawInsights !== null && rawTotals !== null
        ? { insights: rawInsights, totals: rawTotals }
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
    totalsSection.state === "ready" ? totalsSection.data.totals : null
  const isReady = totalsSection.state === "ready"
  const isLoading = totalsSection.state === "loading"
  const spent = spentByCurrency(totals?.totals)
  const categoryData = insights
    ? (insights.by_category ?? [])
        .filter((entry) => entry.amount_minor > 0)
        .sort((left, right) => right.amount_minor - left.amount_minor)
        .map((entry) => ({
          amountMinor: entry.amount_minor,
          category: entry.category,
          label: labels.get(entry.category) ?? entry.category,
          percent: percentOf(entry.amount_minor, insights.my_share_minor),
        }))
    : []
  const monthData = insights
    ? (insights.by_month ?? []).map((entry) => ({
        label: monthLabel(entry.month),
        month: entry.month,
        myShareMinor: entry.my_share_minor,
        paidMinor: entry.paid_minor,
      }))
    : []
  const activeMonths = monthData.filter(
    (entry) => entry.myShareMinor !== 0 || entry.paidMinor !== 0
  )
  const quietMonths = monthData.filter(
    (entry) => entry.myShareMinor === 0 && entry.paidMinor === 0
  )
  const leftOutNote = leftOutCurrenciesNote(insights?.left_out_currencies)

  const isEmpty = spent.length === 0 && categoryData.length === 0

  return (
    <View style={{ gap: TOTALS_GAP }}>
      <Segmented
        columns={2}
        onChange={(next) => {
          setPreset(next)
          setShowQuietMonths(false)
        }}
        options={TOTALS_PRESETS}
        value={preset}
      />

      {isLoading ? <GroupTotalsSkeleton compact={compact} /> : null}

      {totalsSection.state === "failed" ? (
        <SectionError
          onRetry={totalsSection.retry}
          retrying={totalsSection.retrying}
          section="totals"
        />
      ) : null}

      {isReady && isEmpty ? (
        <AppText tone="muted" variant="small">
          {TOTALS_NO_SPENDING_TITLE}
        </AppText>
      ) : null}

      {isReady && !isEmpty ? (
        <>
          <View style={{ gap: 4 }}>
            {spent.map((total) => (
              <AppText key={total.currency} tone="muted" variant="small">
                Spent{" "}
                <Money
                  amountMinor={total.amountMinor}
                  currency={total.currency}
                  tone="ink"
                  variant="small"
                />{" "}
                (in {total.currency})
              </AppText>
            ))}
            <AppText tone="muted" variant="small">
              {totalsSection.data.insights.approximate
                ? "Your estimated share "
                : "Your share "}
              <Money
                amountMinor={totalsSection.data.insights.my_share_minor}
                currency={totalsSection.data.insights.currency}
                tone="ink"
                variant="small"
              />{" "}
              (in {totalsSection.data.insights.currency})
            </AppText>
            {totalsSection.data.insights.rates_date ? (
              <AppText tone="muted" variant="caption">
                at {ratesDateLabel(totalsSection.data.insights.rates_date)}{" "}
                rates
              </AppText>
            ) : null}
          </View>

          {leftOutNote ? (
            <AppText tone="muted" variant="caption">
              {leftOutNote}
            </AppText>
          ) : null}

          {compact ? null : (
            <View>
              <SectionLabel>
                {`Your share by category · ${totalsSection.data.insights.currency}`}
              </SectionLabel>
              {categoryData.length === 0 ? (
                <AppText tone="muted" variant="small">
                  No expenses in this range involve you.
                </AppText>
              ) : (
                <View style={{ gap: LIST_GAP }}>
                  {categoryData.map((entry) => (
                    <View
                      collapsable={false}
                      key={entry.category}
                      style={CATEGORY_LINE}
                      testID="category-line"
                    >
                      <CategoryIcon
                        category={entry.category}
                        size={CATEGORY_ICON_SIZE}
                      />
                      <AppText
                        numberOfLines={2}
                        style={{ flex: 1 }}
                        variant="small"
                      >
                        {entry.label}
                      </AppText>
                      <Money
                        amountMinor={entry.amountMinor}
                        currency={totalsSection.data.insights.currency}
                        tone="muted"
                        variant="small"
                      />
                      <AppText
                        style={{ textAlign: "right", width: PERCENT_WIDTH }}
                        tone="muted"
                        variant="caption"
                      >
                        {Math.round(entry.percent)}%
                      </AppText>
                    </View>
                  ))}
                </View>
              )}
            </View>
          )}
        </>
      ) : null}

      {!compact && insights && monthData.length > 0 ? (
        <View>
          <SectionLabel>{`Your share by month · ${insights.currency}`}</SectionLabel>
          <View style={{ gap: LIST_GAP }}>
            {quietMonths.length > 0 ? (
              <TextLink
                disclosure
                expanded={showQuietMonths}
                onPress={() => setShowQuietMonths((shown) => !shown)}
                tone="accent"
              >
                {showQuietMonths
                  ? "Hide months with no activity"
                  : "Show months with no activity"}
              </TextLink>
            ) : null}
            {[...activeMonths, ...(showQuietMonths ? quietMonths : [])].map(
              (entry) => (
                <View
                  collapsable={false}
                  key={entry.month}
                  style={{ gap: 2 }}
                  testID={
                    entry.myShareMinor === 0 && entry.paidMinor === 0
                      ? "quiet-month"
                      : "active-month"
                  }
                >
                  <AppText variant="small">{entry.label}</AppText>
                  <AppText tone="muted" variant="caption">
                    {TOTALS_LEGEND_MY_SHARE}{" "}
                    <Money
                      amountMinor={entry.myShareMinor}
                      currency={insights.currency}
                      variant="caption"
                    />
                    {` · ${TOTALS_LEGEND_I_PAID} `}
                    <Money
                      amountMinor={entry.paidMinor}
                      currency={insights.currency}
                      variant="caption"
                    />
                  </AppText>
                </View>
              )
            )}
          </View>
        </View>
      ) : null}
    </View>
  )
}

export function TotalsSectionSkeleton({
  compact = false,
}: {
  compact?: boolean
}) {
  return (
    <View>
      <SectionLabelSkeleton width={44} />
      <View style={{ gap: TOTALS_GAP }}>
        <SegmentedSkeleton columns={2} segments={TOTALS_PRESETS.length} />
        <GroupTotalsSkeleton compact={compact} />
      </View>
    </View>
  )
}

export function GroupTotalsSkeleton({
  compact = false,
}: {
  compact?: boolean
}) {
  return (
    <View style={{ gap: TOTALS_GAP }}>
      <SkeletonText variant="small" width="70%" />

      {compact ? null : (
        <>
          <View>
            <SectionLabelSkeleton width={130} />
            <View style={{ gap: LIST_GAP }}>
              {[0, 1, 2].map((line) => (
                <View key={`category-skeleton-${line}`} style={CATEGORY_LINE}>
                  <SkeletonBlock
                    height={CATEGORY_ICON_SIZE}
                    radius={radii.control}
                    width={CATEGORY_ICON_SIZE}
                  />
                  <View style={{ flex: 1 }}>
                    <SkeletonText variant="small" width="60%" />
                  </View>
                  <SkeletonText variant="small" width={54} />
                  <View style={{ width: PERCENT_WIDTH }}>
                    <SkeletonText variant="caption" width="100%" />
                  </View>
                </View>
              ))}
            </View>
          </View>

          <View>
            <SectionLabelSkeleton width={120} />
            <View style={{ gap: LIST_GAP }}>
              {[0, 1].map((line) => (
                <View key={`month-skeleton-${line}`} style={{ gap: 2 }}>
                  <SkeletonText variant="small" width={62} />
                  <SkeletonText variant="caption" width="70%" />
                </View>
              ))}
            </View>
          </View>
        </>
      )}
    </View>
  )
}
