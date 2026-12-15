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
  useGetV1GroupsByGroupId,
  useGetV1GroupsByGroupIdBalances,
  useGetV1Me,
} from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { shouldOfferConversion } from "@/lib/conversion"
import { describeError, isNotFoundError } from "@/lib/errors"
import { usePullToRefresh } from "@/lib/use-pull-to-refresh"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"

export default function GroupBalancesScreen() {
  const router = useRouter()
  const params = useLocalSearchParams<{ id: string }>()
  const groupId = typeof params.id === "string" ? params.id : ""

  const subscribed = useScreenSubscribed()
  const meQuery = useGetV1Me({ query: { subscribed } })
  const groupQuery = useGetV1GroupsByGroupId(groupId, {
    query: { subscribed },
  })
  const balancesQuery = useGetV1GroupsByGroupIdBalances(groupId, undefined, {
    query: { subscribed },
  })

  const me = successData(meQuery.data?.data)
  const group = successData(groupQuery.data?.data)
  const balances = successData(balancesQuery.data?.data)
  const balancesSection = sectionState({
    data: balances,
    error: balancesQuery.error,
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

  const isLoading = groupQuery.isLoading || balancesQuery.isLoading
  const canConvert =
    group !== null &&
    balancesSection.state === "ready" &&
    shouldOfferConversion(
      (balancesSection.data.members ?? []).flatMap(
        (member) => member.balances ?? []
      ),
      group.default_currency
    )

  return (
    <Screen refresh={refresh}>
      <ScreenHeader
        onBack={() => router.back()}
        subtitle={group?.name}
        subtitleLoading={groupQuery.isLoading}
        title="Balances & totals"
      />

      {isLoading && !group ? (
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

      {!groupQuery.isLoading &&
      !group &&
      (!groupQuery.error || isNotFoundError(groupQuery.error)) ? (
        <EmptyState
          actionLabel="Back to groups"
          body="It may have been deleted, or you are not a member any more."
          onAction={() => router.replace("/(tabs)/groups")}
          title="This group is not available."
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
