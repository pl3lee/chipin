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
  GroupTotalsSkeleton,
  TOTALS_GAP,
} from "@/components/groups/group-totals"
import { SegmentedSkeleton } from "@/components/groups/segmented"
import { ScreenHeader } from "@/components/header"
import { Screen } from "@/components/screen"
import { SectionLabel, SectionLabelSkeleton } from "@/components/section-label"
import {
  useGetV1GroupsByGroupId,
  useGetV1GroupsByGroupIdBalances,
  useGetV1Me,
} from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { shouldOfferConversion } from "@/lib/conversion"
import { describeError } from "@/lib/errors"
import { isNotFoundError } from "@/lib/group-error"
import { TOTALS_PRESETS } from "@/lib/group-totals"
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
  const balancesQuery = useGetV1GroupsByGroupIdBalances(groupId, {
    query: { subscribed },
  })

  const me = successData(meQuery.data?.data)
  const group = successData(groupQuery.data?.data)
  const balances = successData(balancesQuery.data?.data)
  const error = groupQuery.error ?? balancesQuery.error ?? meQuery.error

  const refresh = usePullToRefresh([
    groupQuery.refetch,
    balancesQuery.refetch,
    meQuery.refetch,
  ])

  const isLoading = groupQuery.isLoading || balancesQuery.isLoading
  const canConvert =
    group !== null &&
    shouldOfferConversion(
      (balances?.members ?? []).flatMap((member) => member.balances ?? []),
      group.default_currency
    )

  return (
    <Screen refresh={refresh}>
      <ScreenHeader
        onBack={() => router.back()}
        subtitle={group?.name}
        title="Balances & totals"
      />

      {isLoading && !group ? (
        <>
          <GroupBalancesSkeleton />
          <View>
            <SectionLabelSkeleton width={44} />
            <View style={{ gap: TOTALS_GAP }}>
              <SegmentedSkeleton segments={TOTALS_PRESETS.length} />
              <GroupTotalsSkeleton />
            </View>
          </View>
        </>
      ) : null}

      {error && !isNotFoundError(error) ? (
        <ErrorNotice message={describeError(error)} onRetry={refresh.retry} />
      ) : null}

      {!isLoading && !group ? (
        <EmptyState
          actionLabel="Back to groups"
          body="It may have been deleted, or you are not a member any more."
          onAction={() => router.replace("/(tabs)/groups")}
          title="This group is not available."
        />
      ) : null}

      {group ? (
        <>
          <GroupBalances
            balances={balances}
            groupId={groupId}
            meId={me?.id ?? ""}
            onRecordPayment={(personId) =>
              router.push(
                `/settle-up?groupId=${encodeURIComponent(groupId)}&personId=${encodeURIComponent(personId)}`
              )
            }
          />

          {canConvert ? (
            <Button
              label="Convert balances to one currency"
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
