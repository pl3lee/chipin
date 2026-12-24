import type { DebtBody } from "@chipin/core/generated/model"
import {
  GROUP_UNAVAILABLE_ACTION,
  GROUP_UNAVAILABLE_BODY,
  GROUP_UNAVAILABLE_TITLE,
} from "@chipin/core/group-unavailable"
import { sectionState } from "@chipin/core/section-error"
import type { SimplifyRead } from "@chipin/core/simplify-debts"
import { useLocalSearchParams, useRouter } from "expo-router"
import { View } from "react-native"

import { EmptyState } from "@/components/empty-state"
import { ErrorNotice } from "@/components/error-notice"
import {
  GroupSettingsDanger,
  GroupSettingsDangerSkeleton,
} from "@/components/groups/group-settings-danger"
import {
  GroupSettingsDetails,
  GroupSettingsDetailsSkeleton,
} from "@/components/groups/group-settings-details"
import {
  GroupSettingsInvite,
  GroupSettingsInviteSkeleton,
} from "@/components/groups/group-settings-invite"
import {
  GroupSettingsMembers,
  GroupSettingsMembersSkeleton,
} from "@/components/groups/group-settings-members"
import {
  GroupSettingsSplit,
  GroupSettingsSplitSkeleton,
} from "@/components/groups/group-settings-split"
import { ScreenHeader } from "@/components/header"
import { Screen } from "@/components/screen"
import { AppText } from "@/components/text"
import {
  useGetV1GroupsByGroupIdBalances,
  useGetV1Me,
} from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { describeError, isNotFoundError } from "@/lib/errors"
import { useGroup } from "@/lib/use-group"
import { usePullToRefresh } from "@/lib/use-pull-to-refresh"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

export default function GroupSettingsScreen() {
  const router = useRouter()
  const { colors } = useTheme()
  const params = useLocalSearchParams<{ id: string }>()
  const groupId = typeof params.id === "string" ? params.id : ""

  const subscribed = useScreenSubscribed()
  const meQuery = useGetV1Me({ query: { subscribed } })
  const { group, query: groupQuery, unavailable } = useGroup(groupId)
  const balancesQuery = useGetV1GroupsByGroupIdBalances(groupId, undefined, {
    query: { subscribed },
  })
  const me = successData(meQuery.data?.data)
  const balances = successData(balancesQuery.data?.data)
  const balancesSection = sectionState({
    data: balances,
    isPending: balancesQuery.isPending,
    retry: () => void balancesQuery.refetch(),
    retrying: balancesQuery.isFetching,
  })
  const alternateQuery = useGetV1GroupsByGroupIdBalances(
    groupId,
    { simplify: group?.simplify_debts ? "false" : "true" },
    { query: { subscribed } }
  )
  const alternate = successData(alternateQuery.data?.data)
  const currentRead: SimplifyRead<DebtBody> = {
    balances,
    failed: balancesQuery.isError,
    fetching: balancesQuery.isFetching,
    pending: balancesQuery.isPending,
    retry: () => void balancesQuery.refetch(),
  }
  const alternateRead: SimplifyRead<DebtBody> = {
    balances: alternate,
    failed: alternateQuery.isError,
    fetching: alternateQuery.isFetching,
    pending: alternateQuery.isPending,
    retry: () => void alternateQuery.refetch(),
  }
  const balancesSettled =
    balancesQuery.isSuccess &&
    !balancesQuery.isFetching &&
    balances != null &&
    (balances.members ?? []).every((member) =>
      (member.balances ?? []).every((balance) => balance.amount_minor === 0)
    )
  const error = groupQuery.error ?? meQuery.error

  const refresh = usePullToRefresh([
    groupQuery.refetch,
    balancesQuery.refetch,
    alternateQuery.refetch,
    meQuery.refetch,
  ])

  if (unavailable) {
    return (
      <Screen>
        <ScreenHeader onBack={() => router.back()} title="Settings" />
        <EmptyState
          actionLabel={GROUP_UNAVAILABLE_ACTION}
          body={GROUP_UNAVAILABLE_BODY}
          onAction={() => router.replace("/(tabs)/groups")}
          title={GROUP_UNAVAILABLE_TITLE}
        />
      </Screen>
    )
  }

  return (
    <Screen refresh={refresh}>
      <ScreenHeader
        onBack={() => router.back()}
        subtitle={group?.name}
        subtitleLoading={groupQuery.isLoading}
        title="Settings"
      />

      {groupQuery.isLoading ? (
        <>
          <GroupSettingsDetailsSkeleton />
          <GroupSettingsSplitSkeleton />
          <GroupSettingsMembersSkeleton />
          <GroupSettingsInviteSkeleton />
          <GroupSettingsDangerSkeleton />
        </>
      ) : null}

      {error && !isNotFoundError(error) ? (
        <ErrorNotice message={describeError(error)} onRetry={refresh.retry} />
      ) : null}

      {group ? (
        <>
          {group.archived_at ? (
            <View
              style={{
                backgroundColor: colors.cardAlt,
                borderRadius: radii.card,
                gap: 4,
                padding: 14,
              }}
            >
              <AppText variant="heading">This group is archived</AppText>
              <AppText tone="muted" variant="small">
                Its expenses and balances are kept, and you can still add
                expenses. Unarchive it to show it in your groups again.
              </AppText>
            </View>
          ) : null}

          <GroupSettingsDetails key={group.id} group={group} />
          <GroupSettingsSplit
            key={group.id}
            alternate={alternateRead}
            current={currentRead}
            group={group}
            meId={me?.id ?? ""}
          />
          <GroupSettingsMembers
            balances={balancesSection}
            group={group}
            meId={me?.id ?? ""}
            onLeft={() => router.replace("/(tabs)/groups")}
            onSettleUp={(personId) =>
              router.push(
                personId
                  ? `/settle-up?groupId=${encodeURIComponent(group.id)}&personId=${encodeURIComponent(personId)}`
                  : `/settle-up?groupId=${encodeURIComponent(group.id)}`
              )
            }
            onOpenBalances={() => router.push(`/group/${group.id}/balances`)}
          />
          <GroupSettingsInvite group={group} />
          <GroupSettingsDanger
            balancesSettled={balancesSettled}
            group={group}
            onDeleted={() => router.replace("/(tabs)/groups")}
            onOpenBalances={() => router.push(`/group/${group.id}/balances`)}
          />
        </>
      ) : null}
    </Screen>
  )
}
