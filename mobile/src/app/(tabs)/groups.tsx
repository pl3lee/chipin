import { toConvertedAmount } from "@chipin/core/conversion"
import type {
  ConvertedBalancesBody,
  GroupBody,
} from "@chipin/core/generated/model"
import { useRouter } from "expo-router"
import { useState } from "react"
import type { ViewStyle } from "react-native"
import { Pressable, View } from "react-native"
import { ConvertedAmount } from "@/components/conversion/converted-amount"
import { EmptyState } from "@/components/empty-state"
import { ErrorNotice } from "@/components/error-notice"
import { ActionSheet } from "@/components/groups/action-sheet"
import {
  GroupKindIcon,
  GroupKindIconSkeleton,
} from "@/components/groups/group-kind-icon"
import { ScreenHeader } from "@/components/header"
import { HeaderAction } from "@/components/header-action"
import { ListCard } from "@/components/list-card"
import {
  BalanceLabel,
  BalanceLabelSkeleton,
} from "@/components/people/balance-label"
import { Screen } from "@/components/screen"
import { SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { TextLink } from "@/components/text-link"
import { useGetV1Balances, useGetV1Groups } from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { type CurrencyAmount, outstandingBalances } from "@/lib/balance"
import { describeError } from "@/lib/errors"
import { pluralize } from "@/lib/plural"
import { usePullToRefresh } from "@/lib/use-pull-to-refresh"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"
import { useStackedRows } from "@/theme/layout"

const SKELETON_ROWS = [0, 1, 2] as const
const TEXT_GAP = 2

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
      <ConvertedAmount
        converted={toConvertedAmount(converted)}
        direction="sentence"
      />
    </View>
  )

  return (
    <Pressable
      accessibilityHint="Opens the group"
      collapsable={false}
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
        </AppText>
        <AppText numberOfLines={1} tone="muted" variant="caption">
          {pluralize(memberCount, "person", "people")}
        </AppText>
        {group.archived_at ? (
          <AppText tone="muted" variant="caption">
            Archived
          </AppText>
        ) : null}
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
      <GroupKindIconSkeleton />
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
  const [menuOpen, setMenuOpen] = useState(false)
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
      <ScreenHeader
        right={
          <HeaderAction
            accessibilityLabel="New group or join a group"
            name="add"
            onPress={() => setMenuOpen(true)}
          />
        }
        title="Groups"
      />

      {loading ? (
        <ListCard>
          {SKELETON_ROWS.map((line) => (
            <GroupRowSkeleton key={`group-skeleton-${line}`} />
          ))}
        </ListCard>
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
              title="No groups yet"
            />
          ) : null}

          {active.length > 0 ? (
            <ListCard>
              {active.map((group) => (
                <GroupRow
                  converted={lineFor(group.id)?.converted}
                  group={group}
                  key={group.id}
                  net={netFor(group.id)}
                  onPress={() => router.push(`/group/${group.id}`)}
                />
              ))}
            </ListCard>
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
                <ListCard>
                  {archived.map((group) => (
                    <GroupRow
                      converted={lineFor(group.id)?.converted}
                      group={group}
                      key={group.id}
                      net={netFor(group.id)}
                      onPress={() => router.push(`/group/${group.id}`)}
                    />
                  ))}
                </ListCard>
              ) : null}
            </View>
          ) : null}
        </>
      )}
      <ActionSheet
        actions={[
          {
            label: "New group",
            onPress: () => router.push("/group/new"),
          },
          {
            label: "Join a group",
            onPress: () => router.push("/join"),
          },
        ]}
        onClose={() => setMenuOpen(false)}
        visible={menuOpen}
      />
    </Screen>
  )
}
