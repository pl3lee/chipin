import { commonRatesDate } from "@chipin/core/compact-balance"
import type { GroupBody } from "@chipin/core/generated/model"
import { Ionicons } from "@expo/vector-icons"
import { useRouter } from "expo-router"
import { useState } from "react"
import type { ViewStyle } from "react-native"
import { Pressable, View } from "react-native"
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
  CompactBalance,
  CompactBalanceSkeleton,
  CompactRatesNote,
  compactBalanceFor,
} from "@/components/people/compact-balance"
import { Screen } from "@/components/screen"
import { SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { TextLink } from "@/components/text-link"
import { useGetV1Balances, useGetV1Groups } from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { describeError } from "@/lib/errors"
import { pluralize } from "@/lib/plural"
import { usePullToRefresh } from "@/lib/use-pull-to-refresh"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"
import { useStackedRows } from "@/theme/layout"
import { useTheme } from "@/theme/use-theme"

const SKELETON_ROWS = [0, 1, 2] as const
const TEXT_GAP = 2

const rowFrame: ViewStyle = {
  alignItems: "flex-start",
  flexDirection: "row",
  gap: 12,
  minHeight: 64,
  paddingHorizontal: 14,
  paddingVertical: 12,
}

const GroupRow = ({
  balance,
  group,
  onPress,
  showRatesDate,
}: {
  balance: ReturnType<typeof compactBalanceFor>
  group: GroupBody
  onPress: () => void
  showRatesDate: boolean
}) => {
  const { colors } = useTheme()
  const memberCount = group.members?.length ?? 0
  const stacked = useStackedRows()
  const originalCount = balance.owed.length + balance.owe.length
  const simple =
    balance.direction === "settled" ||
    (balance.direction !== "mixed" &&
      balance.estimate === null &&
      originalCount <= 1)
  const beside = simple && !stacked

  const balanceView = (
    <CompactBalance
      align={beside ? "end" : "start"}
      balance={balance}
      showDirectionWords
      showRatesDate={beside ? false : showRatesDate}
    />
  )

  return (
    <Pressable
      accessibilityHint="Opens the group"
      collapsable={false}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({
        ...rowFrame,
        opacity: pressed ? 0.65 : 1,
      })}
      testID="group-row"
    >
      <GroupKindIcon kind={group.kind} />
      <View style={{ flex: 1, gap: TEXT_GAP, minWidth: 0 }}>
        <View
          style={{ alignItems: "flex-start", flexDirection: "row", gap: 8 }}
        >
          <View style={{ flex: 1, gap: TEXT_GAP, minWidth: 0 }}>
            <AppText variant="heading">{group.name}</AppText>
            <AppText numberOfLines={1} tone="muted" variant="caption">
              {pluralize(memberCount, "person", "people")}
            </AppText>
            {group.archived_at ? (
              <AppText tone="muted" variant="caption">
                Archived
              </AppText>
            ) : null}
          </View>
          {beside ? (
            <View
              style={{ alignItems: "flex-end", flexShrink: 1, maxWidth: "52%" }}
            >
              {balanceView}
            </View>
          ) : null}
          <View accessibilityElementsHidden importantForAccessibility="no">
            <Ionicons color={colors.muted} name="chevron-forward" size={18} />
          </View>
        </View>
        {beside ? null : <View style={{ paddingTop: 2 }}>{balanceView}</View>}
      </View>
    </Pressable>
  )
}

function GroupRowSkeleton() {
  return (
    <View style={rowFrame}>
      <GroupKindIconSkeleton />
      <View style={{ flex: 1, gap: TEXT_GAP, minWidth: 0 }}>
        <SkeletonText variant="heading" width="55%" />
        <SkeletonText variant="caption" width="30%" />
        <View style={{ paddingTop: 2 }}>
          <CompactBalanceSkeleton />
        </View>
      </View>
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

  const balanceFor = (groupId: string) => {
    const line = lineFor(groupId)
    return compactBalanceFor(line?.balances, line?.converted)
  }

  const displayedGroups = showArchived ? [...active, ...archived] : active
  const estimates = displayedGroups.map(
    (group) => balanceFor(group.id).estimate
  )
  const sharedRatesDate = commonRatesDate(estimates)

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

          {!error && groups.length > 0 && sharedRatesDate !== null ? (
            <CompactRatesNote estimates={estimates} />
          ) : null}

          {active.length > 0 ? (
            <ListCard>
              {active.map((group) => (
                <GroupRow
                  balance={balanceFor(group.id)}
                  group={group}
                  key={group.id}
                  onPress={() => router.push(`/group/${group.id}`)}
                  showRatesDate={sharedRatesDate === null}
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
                      balance={balanceFor(group.id)}
                      group={group}
                      key={group.id}
                      onPress={() => router.push(`/group/${group.id}`)}
                      showRatesDate={sharedRatesDate === null}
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
