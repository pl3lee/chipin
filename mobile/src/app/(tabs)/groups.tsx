import { useRouter } from "expo-router"
import { useState } from "react"
import type { ViewStyle } from "react-native"
import { Pressable, View } from "react-native"

import { Button } from "@/components/button"
import { ConvertedAmount } from "@/components/conversion/converted-amount"
import { EmptyState } from "@/components/empty-state"
import { ErrorNotice } from "@/components/error-notice"
import { GroupKindIcon } from "@/components/groups/group-kind-icon"
import { ScreenHeader } from "@/components/header"
import {
  BalanceLabel,
  BalanceLabelSkeleton,
} from "@/components/people/balance-label"
import { Screen } from "@/components/screen"
import { SkeletonBlock, SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { TextLink } from "@/components/text-link"
import { useGetV1Balances, useGetV1Groups } from "@/generated/api/client"
import type { ConvertedBalancesBody, GroupBody } from "@/generated/api/model"
import { successData } from "@/lib/api-response"
import { type CurrencyAmount, outstandingBalances } from "@/lib/balance"
import { describeError } from "@/lib/errors"
import { pluralize } from "@/lib/plural"
import { usePullToRefresh } from "@/lib/use-pull-to-refresh"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"
import { useLargeText, useStackedRows } from "@/theme/layout"
import { radii, type ThemeColors } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

const SKELETON_ROWS = [0, 1, 2] as const
const KIND_ICON_SIZE = 34
const TEXT_GAP = 2

const listCard = (colors: ThemeColors): ViewStyle => ({
  backgroundColor: colors.card,
  borderColor: colors.border,
  borderRadius: radii.card,
  borderWidth: 1,
  overflow: "hidden",
})

const rowFrame = (stacked: boolean): ViewStyle => ({
  alignItems: stacked ? "flex-start" : "center",
  flexDirection: "row",
  gap: 12,
  minHeight: 64,
  paddingHorizontal: 14,
  paddingVertical: 12,
})

const amountsFrame = (stacked: boolean): ViewStyle => ({
  alignItems: stacked ? "flex-start" : "flex-end",
  flexShrink: 1,
  gap: TEXT_GAP,
  maxWidth: stacked ? "100%" : "52%",
})

const GroupRow = ({
  converted,
  group,
  net,
  onPress,
}: {
  converted?: ConvertedBalancesBody | null
  group: GroupBody
  net: readonly CurrencyAmount[]
  onPress: () => void
}) => {
  const memberCount = group.members?.length ?? 0
  // A long balance next to a long name has no room on a narrow phone; it reads
  // under the name instead of squeezing the name into two broken words.
  const stacked = useStackedRows()

  const balances = (
    <View style={amountsFrame(stacked)}>
      {net.length === 0 ? (
        <BalanceLabel amountMinor={0} currency={group.default_currency} />
      ) : (
        // Beside the name the label and the amount take one line each so the
        // column stays narrow and the name reads whole; under the name they
        // stay one sentence.
        net.map((balance) => (
          <BalanceLabel
            amountMinor={balance.amountMinor}
            currency={balance.currency}
            key={balance.currency}
            twoLine={!stacked}
          />
        ))
      )}
      <ConvertedAmount converted={converted} />
    </View>
  )

  return (
    <Pressable
      accessibilityHint="Opens the group"
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({
        ...rowFrame(stacked),
        opacity: pressed ? 0.65 : 1,
      })}
      testID="group-row"
    >
      <GroupKindIcon kind={group.kind} />
      <View style={{ flex: 1, gap: TEXT_GAP }}>
        <AppText numberOfLines={stacked ? 2 : 1} variant="heading">
          {group.name}
          {group.archived_at ? " · archived" : ""}
        </AppText>
        <AppText numberOfLines={1} tone="muted" variant="caption">
          {pluralize(memberCount, "person", "people")}
        </AppText>
        {stacked ? <View style={{ paddingTop: 2 }}>{balances}</View> : null}
      </View>
      {stacked ? null : balances}
    </Pressable>
  )
}

function GroupRowSkeleton() {
  const stacked = useStackedRows()

  const amounts = (
    <View style={amountsFrame(stacked)}>
      <BalanceLabelSkeleton twoLine={!stacked} />
    </View>
  )

  return (
    <View style={rowFrame(stacked)}>
      <SkeletonBlock
        height={KIND_ICON_SIZE}
        radius={radii.control}
        width={KIND_ICON_SIZE}
      />
      <View style={{ flex: 1, gap: TEXT_GAP }}>
        <SkeletonText variant="heading" width="50%" />
        <SkeletonText variant="caption" width="30%" />
        {stacked ? <View style={{ paddingTop: 2 }}>{amounts}</View> : null}
      </View>
      {stacked ? null : amounts}
    </View>
  )
}

export default function GroupsScreen() {
  const router = useRouter()
  const { colors } = useTheme()
  // Two half-width buttons leave "Join a group" two words at the largest text
  // size, so they stack instead.
  const stackedActions = useLargeText()
  const [showArchived, setShowArchived] = useState(false)
  const subscribed = useScreenSubscribed()
  const groupsQuery = useGetV1Groups(
    { include_archived: true },
    { query: { subscribed } }
  )
  const balancesQuery = useGetV1Balances({ query: { subscribed } })

  const groups = successData(groupsQuery.data?.data)?.groups ?? []
  const groupBalances = successData(balancesQuery.data?.data)?.groups ?? []
  const error = groupsQuery.error ?? balancesQuery.error
  const loading = groupsQuery.isLoading || balancesQuery.isLoading
  const active = groups.filter((group) => !group.archived_at)
  const archived = groups.filter((group) => group.archived_at)

  const lineFor = (groupId: string) =>
    groupBalances.find((entry) => entry.group_id === groupId)

  const netFor = (groupId: string) =>
    outstandingBalances(lineFor(groupId)?.balances)

  const refresh = usePullToRefresh([groupsQuery.refetch, balancesQuery.refetch])

  return (
    <Screen refresh={refresh}>
      <ScreenHeader title="Groups" />

      <View
        style={{ flexDirection: stackedActions ? "column" : "row", gap: 10 }}
      >
        <Button
          label="New group"
          onPress={() => router.push("/group/new")}
          style={stackedActions ? undefined : { flex: 1 }}
        />
        <Button
          label="Join a group"
          onPress={() => router.push("/join")}
          style={stackedActions ? undefined : { flex: 1 }}
          variant="secondary"
        />
      </View>

      {loading ? (
        <View style={listCard(colors)}>
          {SKELETON_ROWS.map((line) => (
            <View key={`group-skeleton-${line}`}>
              {line > 0 ? (
                <View style={{ backgroundColor: colors.border, height: 1 }} />
              ) : null}
              <GroupRowSkeleton />
            </View>
          ))}
        </View>
      ) : (
        <>
          {error ? (
            <ErrorNotice
              message={describeError(error)}
              onRetry={refresh.retry}
            />
          ) : null}

          {!error && groups.length === 0 ? (
            <EmptyState
              actionLabel="Create your first group"
              body="Start with a home, a trip, or the people you split bills with."
              onAction={() => router.push("/group/new")}
              title="No groups yet."
            />
          ) : null}

          {active.length > 0 ? (
            <View style={listCard(colors)}>
              {active.map((group, index) => (
                <View key={group.id}>
                  {index > 0 ? (
                    <View
                      style={{ backgroundColor: colors.border, height: 1 }}
                    />
                  ) : null}
                  <GroupRow
                    converted={lineFor(group.id)?.converted}
                    group={group}
                    net={netFor(group.id)}
                    onPress={() => router.push(`/group/${group.id}`)}
                  />
                </View>
              ))}
            </View>
          ) : null}

          {archived.length > 0 ? (
            <View style={{ gap: 8 }}>
              <TextLink
                expanded={showArchived}
                onPress={() => setShowArchived((shown) => !shown)}
              >
                {showArchived
                  ? "Hide archived"
                  : `Show ${pluralize(archived.length, "archived group")}`}
              </TextLink>

              {showArchived ? (
                <View style={listCard(colors)}>
                  {archived.map((group, index) => (
                    <View key={group.id}>
                      {index > 0 ? (
                        <View
                          style={{ backgroundColor: colors.border, height: 1 }}
                        />
                      ) : null}
                      <GroupRow
                        converted={lineFor(group.id)?.converted}
                        group={group}
                        net={netFor(group.id)}
                        onPress={() => router.push(`/group/${group.id}`)}
                      />
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
          ) : null}
        </>
      )}
    </Screen>
  )
}
