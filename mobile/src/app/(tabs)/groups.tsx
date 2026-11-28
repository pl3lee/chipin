import { useRouter } from "expo-router"
import { Pressable, View } from "react-native"
import { Divider } from "@/components/divider"
import { EmptyState } from "@/components/empty-state"
import { ErrorNotice } from "@/components/error-notice"
import { ScreenHeader } from "@/components/header"
import { Money } from "@/components/money"
import { Screen } from "@/components/screen"
import { SkeletonList } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { useGetV1Balances, useGetV1Groups } from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { outstandingBalances } from "@/lib/balance"
import { describeError } from "@/lib/errors"
import { pluralize } from "@/lib/plural"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

export default function GroupsScreen() {
  const router = useRouter()
  const { colors } = useTheme()
  const groupsQuery = useGetV1Groups({ include_archived: false })
  const balancesQuery = useGetV1Balances()
  const groups = successData(groupsQuery.data?.data)?.groups ?? []
  const balances = successData(balancesQuery.data?.data)
  const groupBalances = balances?.groups ?? []
  const error = groupsQuery.error ?? balancesQuery.error

  const refresh = () => {
    void Promise.all([groupsQuery.refetch(), balancesQuery.refetch()])
  }

  return (
    <Screen
      onRefresh={refresh}
      refreshing={groupsQuery.isFetching || balancesQuery.isFetching}
    >
      <ScreenHeader title="Groups" />

      {groupsQuery.isLoading || balancesQuery.isLoading ? (
        <SkeletonList rows={3} />
      ) : null}

      {error ? (
        <ErrorNotice message={describeError(error)} onRetry={refresh} />
      ) : null}

      {!groupsQuery.isLoading && !error && groups.length === 0 ? (
        <EmptyState
          actionLabel="Refresh"
          body="Create one in the web app and it appears here."
          onAction={refresh}
          title="No groups yet."
        />
      ) : null}

      {groups.length > 0 ? (
        <View
          style={{
            backgroundColor: colors.card,
            borderColor: colors.border,
            borderRadius: radii.card,
            borderWidth: 1,
            overflow: "hidden",
          }}
        >
          {groups.map((group, index) => {
            const mine = outstandingBalances(
              groupBalances.find((entry) => entry.group_id === group.id)
                ?.balances
            )
            const memberCount = group.members?.length ?? 0

            return (
              <View key={group.id}>
                <Pressable
                  accessibilityHint="Opens the group"
                  accessibilityRole="button"
                  onPress={() => router.push(`/group/${group.id}`)}
                  style={({ pressed }) => ({
                    gap: 4,
                    opacity: pressed ? 0.65 : 1,
                    paddingHorizontal: 16,
                    paddingVertical: 14,
                  })}
                >
                  <AppText variant="heading">{group.name}</AppText>
                  <AppText tone="muted" variant="small">
                    {pluralize(memberCount, "person", "people")}
                    {balances && mine.length === 0 ? " · settled up" : ""}
                  </AppText>
                  {mine.map((balance) => (
                    <AppText key={balance.currency} variant="small">
                      <AppText tone="muted" variant="small">
                        {balance.amountMinor > 0 ? "You are owed " : "You owe "}
                      </AppText>
                      <Money
                        amountMinor={Math.abs(balance.amountMinor)}
                        currency={balance.currency}
                        tone={balance.amountMinor > 0 ? "owed" : "owe"}
                      />
                    </AppText>
                  ))}
                </Pressable>
                {index < groups.length - 1 ? <Divider /> : null}
              </View>
            )
          })}
        </View>
      ) : null}
    </Screen>
  )
}
