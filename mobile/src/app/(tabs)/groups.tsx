import { useRouter } from "expo-router"
import { useState } from "react"
import { Pressable, useWindowDimensions, View } from "react-native"

import { Button } from "@/components/button"
import { ConvertedAmount } from "@/components/conversion/converted-amount"
import { EmptyState } from "@/components/empty-state"
import { ErrorNotice } from "@/components/error-notice"
import { GroupKindIcon } from "@/components/groups/group-kind-icon"
import { ScreenHeader } from "@/components/header"
import { Money } from "@/components/money"
import { Screen } from "@/components/screen"
import { SkeletonList } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { useGetV1Balances, useGetV1Groups } from "@/generated/api/client"
import type { ConvertedBalancesBody, GroupBody } from "@/generated/api/model"
import { successData } from "@/lib/api-response"
import { type CurrencyAmount, outstandingBalances } from "@/lib/balance"
import { describeError } from "@/lib/errors"
import { pluralize } from "@/lib/plural"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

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
  const { fontScale, width } = useWindowDimensions()
  // A long balance next to a long name has no room on a narrow phone; it reads
  // under the name instead of squeezing the name into two broken words.
  const stacked = width <= 380 || fontScale > 1.15

  const balances =
    net.length === 0 ? (
      <AppText numberOfLines={1} tone="muted" variant="small">
        Settled up
      </AppText>
    ) : (
      <View
        style={{
          alignItems: stacked ? "flex-start" : "flex-end",
          flexShrink: 1,
          gap: 2,
          maxWidth: stacked ? "100%" : "46%",
        }}
      >
        {net.map((balance) => (
          <AppText
            key={balance.currency}
            style={stacked ? undefined : { textAlign: "right" }}
            variant="small"
          >
            <AppText tone="muted" variant="small">
              {balance.amountMinor > 0 ? "You are owed " : "You owe "}
            </AppText>
            <Money
              amountMinor={Math.abs(balance.amountMinor)}
              currency={balance.currency}
              tone={balance.amountMinor > 0 ? "owed" : "owe"}
              variant="small"
            />
          </AppText>
        ))}
        <ConvertedAmount converted={converted} />
      </View>
    )

  return (
    <Pressable
      accessibilityHint="Opens the group"
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({
        alignItems: "center",
        flexDirection: "row",
        gap: 12,
        minHeight: 64,
        opacity: pressed ? 0.65 : 1,
        paddingHorizontal: 14,
        paddingVertical: 12,
      })}
      testID="group-row"
    >
      <GroupKindIcon kind={group.kind} />
      <View style={{ flex: 1, gap: 2 }}>
        <AppText numberOfLines={2} variant="heading">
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

export default function GroupsScreen() {
  const router = useRouter()
  const { colors } = useTheme()
  const { fontScale } = useWindowDimensions()
  // Two half-width buttons leave "Join a group" two words at the largest text
  // size, so they stack instead.
  const stackedActions = fontScale > 1.15
  const [showArchived, setShowArchived] = useState(false)
  const groupsQuery = useGetV1Groups({ include_archived: true })
  const balancesQuery = useGetV1Balances()

  const groups = successData(groupsQuery.data?.data)?.groups ?? []
  const groupBalances = successData(balancesQuery.data?.data)?.groups ?? []
  const error = groupsQuery.error ?? balancesQuery.error
  const active = groups.filter((group) => !group.archived_at)
  const archived = groups.filter((group) => group.archived_at)

  const lineFor = (groupId: string) =>
    groupBalances.find((entry) => entry.group_id === groupId)

  const netFor = (groupId: string) =>
    outstandingBalances(lineFor(groupId)?.balances)

  const refresh = () => {
    void Promise.all([groupsQuery.refetch(), balancesQuery.refetch()])
  }

  return (
    <Screen
      onRefresh={refresh}
      refreshing={groupsQuery.isFetching || balancesQuery.isFetching}
    >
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

      {groupsQuery.isLoading || balancesQuery.isLoading ? (
        <SkeletonList rows={3} />
      ) : null}

      {error ? (
        <ErrorNotice message={describeError(error)} onRetry={refresh} />
      ) : null}

      {!groupsQuery.isLoading && !error && groups.length === 0 ? (
        <EmptyState
          actionLabel="Create your first group"
          body="Start with a home, a trip, or the people you split bills with."
          onAction={() => router.push("/group/new")}
          title="No groups yet."
        />
      ) : null}

      {active.length > 0 ? (
        <View
          style={{
            backgroundColor: colors.card,
            borderColor: colors.border,
            borderRadius: radii.card,
            borderWidth: 1,
            overflow: "hidden",
          }}
        >
          {active.map((group, index) => (
            <View key={group.id}>
              {index > 0 ? (
                <View style={{ backgroundColor: colors.border, height: 1 }} />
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
          <Pressable
            accessibilityRole="button"
            hitSlop={8}
            onPress={() => setShowArchived((shown) => !shown)}
            style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
          >
            <AppText tone="muted" variant="small">
              {showArchived
                ? "Hide archived"
                : `Show ${pluralize(archived.length, "archived group")}`}
            </AppText>
          </Pressable>

          {showArchived ? (
            <View
              style={{
                backgroundColor: colors.card,
                borderColor: colors.border,
                borderRadius: radii.card,
                borderWidth: 1,
                overflow: "hidden",
              }}
            >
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
    </Screen>
  )
}
