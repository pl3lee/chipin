import {
  GROUP_UNAVAILABLE_ACTION,
  GROUP_UNAVAILABLE_BODY,
  GROUP_UNAVAILABLE_TITLE,
} from "@chipin/core/group-unavailable"
import { sectionState } from "@chipin/core/section-error"
import { useLocalSearchParams, useRouter } from "expo-router"
import { View } from "react-native"

import { Button } from "@/components/button"
import { EmptyState } from "@/components/empty-state"
import { ErrorNotice } from "@/components/error-notice"
import {
  GroupBalances,
  GroupBalancesSkeleton,
} from "@/components/groups/group-balances"
import {
  GroupTotals,
  TotalsSectionSkeleton,
} from "@/components/groups/group-totals"
import { ScreenHeader } from "@/components/header"
import { Screen } from "@/components/screen"
import { SectionError } from "@/components/section-error"
import { SectionLabel } from "@/components/section-label"
import {
  useGetV1GroupsByGroupIdBalances,
  useGetV1Me,
} from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { shouldOfferConversion } from "@/lib/conversion"
import { describeError, isNotFoundError } from "@/lib/errors"
import { useGroup } from "@/lib/use-group"
import { usePullToRefresh } from "@/lib/use-pull-to-refresh"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"

export default function GroupBalancesScreen() {
  const router = useRouter()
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
  const pageError = groupQuery.error ?? meQuery.error

  const refresh = usePullToRefresh([
    groupQuery.refetch,
    balancesQuery.refetch,
    meQuery.refetch,
  ])

  const canConvert =
    group !== undefined &&
    group !== null &&
    balancesSection.state === "ready" &&
    shouldOfferConversion(
      (balancesSection.data.members ?? []).flatMap(
        (member) => member.balances ?? []
      ),
      group.default_currency
    )

  if (unavailable) {
    return (
      <Screen>
        <ScreenHeader onBack={() => router.back()} title="Balances & totals" />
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
        title="Balances & totals"
      />

      {groupQuery.isLoading && !group ? (
        <>
          <GroupBalancesSkeleton />
          <TotalsSectionSkeleton />
        </>
      ) : null}

      {pageError && !isNotFoundError(pageError) ? (
        <ErrorNotice
          message={describeError(pageError)}
          onRetry={refresh.retry}
        />
      ) : null}

      {group ? (
        <>
          {balancesSection.state === "loading" ? (
            <GroupBalancesSkeleton />
          ) : balancesSection.state === "failed" ? (
            <SectionError
              onRetry={balancesSection.retry}
              retrying={balancesSection.retrying}
              section="balances"
            />
          ) : (
            <GroupBalances
              balances={balancesSection.data}
              groupId={groupId}
              meId={me?.id ?? ""}
              onRecordPayment={(personId) =>
                router.push(
                  `/settle-up?groupId=${encodeURIComponent(groupId)}&personId=${encodeURIComponent(personId)}`
                )
              }
            />
          )}

          {canConvert ? (
            <Button
              label="Convert balances"
              onPress={() =>
                router.push({
                  pathname: "/convert",
                  params: { groupId: group.id },
                })
              }
              variant="secondary"
            />
          ) : null}

          <View>
            <SectionLabel>Totals</SectionLabel>
            <GroupTotals groupId={groupId} />
          </View>
        </>
      ) : null}
    </Screen>
  )
}
