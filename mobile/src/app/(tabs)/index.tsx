import { useRouter } from "expo-router"
import { View } from "react-native"

import { Avatar } from "@/components/avatar"
import { Divider } from "@/components/divider"
import { EmptyState } from "@/components/empty-state"
import { ErrorNotice } from "@/components/error-notice"
import { ScreenHeader } from "@/components/header"
import { Money } from "@/components/money"
import { Screen } from "@/components/screen"
import { SkeletonList } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { useGetV1Balances } from "@/generated/api/client"
import type { Person } from "@/generated/api/model"
import { successData } from "@/lib/api-response"
import type { CurrencyAmount } from "@/lib/balance"
import { netSentence, outstandingBalances } from "@/lib/balance"
import { describeError } from "@/lib/errors"

type FriendRow = {
  balances: CurrencyAmount[]
  person: Person
}

const magnitude = (balances: readonly CurrencyAmount[]) =>
  balances.reduce((sum, balance) => sum + Math.abs(balance.amountMinor), 0)

export default function HomeScreen() {
  const router = useRouter()
  const balancesQuery = useGetV1Balances()
  const balances = successData(balancesQuery.data?.data)

  const totals = (balances?.totals ?? []).filter(
    (total) =>
      total.net_minor !== 0 ||
      total.i_owe_minor !== 0 ||
      total.owed_to_me_minor !== 0
  )

  const friends: FriendRow[] = (balances?.friends ?? [])
    .map((friend) => ({
      balances: outstandingBalances(friend.balances),
      person: friend.person,
    }))
    .filter((friend) => friend.balances.length > 0)
    .sort((left, right) => magnitude(right.balances) - magnitude(left.balances))

  const settled = totals.length === 0 && friends.length === 0

  return (
    <Screen
      onRefresh={() => void balancesQuery.refetch()}
      refreshing={balancesQuery.isFetching}
    >
      <ScreenHeader title="Home" />

      {balancesQuery.isLoading ? <SkeletonList rows={4} /> : null}

      {balancesQuery.error ? (
        <ErrorNotice
          message={describeError(balancesQuery.error)}
          onRetry={() => void balancesQuery.refetch()}
        />
      ) : null}

      {!balancesQuery.isLoading && !balancesQuery.error && settled ? (
        <EmptyState
          actionLabel="Go to groups"
          body="Add an expense in a group and it shows up here."
          onAction={() => router.navigate("/(tabs)/groups")}
          title="You're all settled up."
        />
      ) : null}

      {!settled && totals.length > 0 ? (
        <View style={{ gap: 18 }}>
          {totals.map((total) => (
            <View key={total.currency} style={{ gap: 4 }}>
              <View
                style={{
                  alignItems: "baseline",
                  flexDirection: "row",
                  flexWrap: "wrap",
                  gap: 8,
                }}
              >
                <AppText variant="title">
                  {netSentence(total.net_minor)}
                </AppText>
                {total.net_minor !== 0 ? (
                  <Money
                    amountMinor={Math.abs(total.net_minor)}
                    currency={total.currency}
                    tone={total.net_minor > 0 ? "owed" : "owe"}
                    variant="moneyLarge"
                  />
                ) : null}
              </View>
              {total.i_owe_minor !== 0 && total.owed_to_me_minor !== 0 ? (
                <AppText tone="muted" variant="small">
                  {total.i_owe_minor !== 0 ? (
                    <>
                      You owe{" "}
                      <Money
                        amountMinor={total.i_owe_minor}
                        currency={total.currency}
                        tone="owe"
                      />
                    </>
                  ) : null}
                  {total.i_owe_minor !== 0 && total.owed_to_me_minor !== 0
                    ? " · "
                    : ""}
                  {total.owed_to_me_minor !== 0 ? (
                    <>
                      you are owed{" "}
                      <Money
                        amountMinor={total.owed_to_me_minor}
                        currency={total.currency}
                        tone="owed"
                      />
                    </>
                  ) : null}
                </AppText>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}

      {friends.length > 0 ? (
        <View style={{ gap: 10 }}>
          <AppText variant="heading">People</AppText>
          <View>
            {friends.map((friend, index) => (
              <View key={friend.person.id}>
                <View
                  style={{
                    alignItems: "center",
                    flexDirection: "row",
                    gap: 12,
                    paddingVertical: 14,
                  }}
                >
                  <Avatar
                    id={friend.person.id}
                    isPlaceholder={friend.person.is_placeholder}
                    name={friend.person.name}
                  />
                  <View style={{ flex: 1, gap: 3 }}>
                    <AppText variant="heading">
                      {friend.person.name.trim() || "Someone"}
                    </AppText>
                    {friend.balances.map((balance) => (
                      <AppText
                        key={balance.currency}
                        tone="muted"
                        variant="small"
                      >
                        {balance.amountMinor > 0 ? "owes you " : "you owe "}
                        <Money
                          amountMinor={Math.abs(balance.amountMinor)}
                          currency={balance.currency}
                          tone={balance.amountMinor > 0 ? "owed" : "owe"}
                        />
                      </AppText>
                    ))}
                  </View>
                </View>
                {index < friends.length - 1 ? <Divider /> : null}
              </View>
            ))}
          </View>
        </View>
      ) : null}
    </Screen>
  )
}
