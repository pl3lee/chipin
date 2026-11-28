import { useLocalSearchParams, useRouter } from "expo-router"
import { View } from "react-native"

import { Avatar } from "@/components/avatar"
import { Button } from "@/components/button"
import { Divider } from "@/components/divider"
import { EmptyState } from "@/components/empty-state"
import { ErrorNotice } from "@/components/error-notice"
import { ExpenseRow } from "@/components/expense-row"
import { ScreenHeader } from "@/components/header"
import { Money } from "@/components/money"
import { Screen } from "@/components/screen"
import { SkeletonList } from "@/components/skeleton"
import { AppText } from "@/components/text"
import {
  useGetV1Expenses,
  useGetV1GroupsByGroupId,
  useGetV1GroupsByGroupIdBalances,
  useGetV1Me,
} from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { outstandingBalances } from "@/lib/balance"
import { describeError } from "@/lib/errors"
import { displayName } from "@/lib/person"
import { pluralize } from "@/lib/plural"
import { useTheme } from "@/theme/use-theme"

export default function GroupDetailScreen() {
  const router = useRouter()
  const { colors } = useTheme()
  const params = useLocalSearchParams<{ id: string }>()
  const groupId = typeof params.id === "string" ? params.id : ""

  const meQuery = useGetV1Me()
  const groupQuery = useGetV1GroupsByGroupId(groupId)
  const balancesQuery = useGetV1GroupsByGroupIdBalances(groupId)
  const expensesQuery = useGetV1Expenses({ group_id: groupId, limit: "50" })

  const me = successData(meQuery.data?.data)
  const meId = me?.id ?? ""
  const group = successData(groupQuery.data?.data)
  const groupBalances = successData(balancesQuery.data?.data)
  const expensesData = successData(expensesQuery.data?.data)
  const expenses = expensesData?.expenses ?? []
  const members = group?.members ?? []

  const error =
    groupQuery.error ??
    balancesQuery.error ??
    expensesQuery.error ??
    meQuery.error

  const refresh = () => {
    void Promise.all([
      groupQuery.refetch(),
      balancesQuery.refetch(),
      expensesQuery.refetch(),
      meQuery.refetch(),
    ])
  }

  const myLines = outstandingBalances(
    (groupBalances?.members ?? []).find((member) => member.person.id === meId)
      ?.balances
  )

  const myDebts = (groupBalances?.debts ?? []).filter(
    (debt) => debt.from.id === meId || debt.to.id === meId
  )

  const memberLines = (groupBalances?.members ?? [])
    .map((member) => ({
      balances: outstandingBalances(member.balances),
      person: member.person,
    }))
    .filter((member) => member.balances.length > 0)

  return (
    <Screen
      onRefresh={refresh}
      refreshing={
        groupQuery.isFetching ||
        balancesQuery.isFetching ||
        expensesQuery.isFetching
      }
    >
      <ScreenHeader
        onBack={() => router.back()}
        subtitle={
          members.length > 0
            ? pluralize(members.length, "person", "people")
            : undefined
        }
        title={group?.name ?? "Group"}
      />

      {groupQuery.isLoading || balancesQuery.isLoading ? (
        <SkeletonList rows={3} />
      ) : null}

      {error ? (
        <ErrorNotice message={describeError(error)} onRetry={refresh} />
      ) : null}

      {group && groupBalances ? (
        <View style={{ gap: 8 }}>
          {myDebts.length > 0 ? (
            myDebts.slice(0, 3).map((debt) => (
              <AppText
                key={`${debt.from.id}-${debt.to.id}-${debt.currency}`}
                variant="body"
              >
                {debt.from.id === meId ? "You owe " : ""}
                {debt.from.id === meId
                  ? displayName(debt.to, meId)
                  : displayName(debt.from, meId)}
                {debt.to.id === meId ? " owes you " : " "}
                <Money
                  amountMinor={debt.amount_minor}
                  currency={debt.currency}
                  tone={debt.from.id === meId ? "owe" : "owed"}
                />
              </AppText>
            ))
          ) : myLines.length > 0 ? (
            myLines.map((balance) => (
              <AppText key={balance.currency} variant="body">
                {balance.amountMinor > 0 ? "You are owed " : "You owe "}
                <Money
                  amountMinor={Math.abs(balance.amountMinor)}
                  currency={balance.currency}
                  tone={balance.amountMinor > 0 ? "owed" : "owe"}
                />
              </AppText>
            ))
          ) : (
            <AppText tone="muted">You're settled up in this group.</AppText>
          )}
          {myDebts.length > 3 ? (
            <AppText tone="muted" variant="small">
              and {myDebts.length - 3} more
            </AppText>
          ) : null}
        </View>
      ) : null}

      <Button
        disabled={!group || !me}
        label="Add expense"
        onPress={() => router.push(`/group/${groupId}/expense`)}
      />

      {groupBalances ? (
        <View
          style={{
            backgroundColor: colors.card,
            borderColor: colors.border,
            borderRadius: 12,
            borderWidth: 1,
            overflow: "hidden",
          }}
        >
          <View style={{ paddingHorizontal: 16, paddingTop: 14 }}>
            <AppText variant="heading">Balances</AppText>
          </View>
          {memberLines.length === 0 ? (
            <AppText style={{ padding: 16 }} tone="muted" variant="small">
              Everyone is settled up.
            </AppText>
          ) : (
            memberLines.map((member, index) => (
              <View key={member.person.id}>
                <View
                  style={{
                    alignItems: "center",
                    flexDirection: "row",
                    gap: 12,
                    padding: 14,
                  }}
                >
                  <Avatar
                    id={member.person.id}
                    isPlaceholder={member.person.is_placeholder}
                    name={member.person.name}
                  />
                  <View style={{ flex: 1, gap: 2 }}>
                    <AppText variant="heading">
                      {displayName(member.person, meId)}
                    </AppText>
                    {member.balances.map((balance) => (
                      <AppText
                        key={balance.currency}
                        tone="muted"
                        variant="small"
                      >
                        {balance.amountMinor > 0
                          ? member.person.id === meId
                            ? "you are owed "
                            : "is owed "
                          : member.person.id === meId
                            ? "you owe "
                            : "owes "}
                        <Money
                          amountMinor={Math.abs(balance.amountMinor)}
                          currency={balance.currency}
                          tone={balance.amountMinor > 0 ? "owed" : "owe"}
                        />
                      </AppText>
                    ))}
                  </View>
                </View>
                {index < memberLines.length - 1 ? <Divider /> : null}
              </View>
            ))
          )}
        </View>
      ) : null}

      <View style={{ gap: 10 }}>
        <AppText variant="heading">Expenses</AppText>
        {expensesQuery.isLoading ? <SkeletonList rows={2} /> : null}
        {expensesData && expenses.length === 0 ? (
          <EmptyState
            body="Add the first one from this screen."
            title="No expenses yet."
          />
        ) : null}
        {expenses.length > 0 ? (
          <View
            style={{
              backgroundColor: colors.card,
              borderColor: colors.border,
              borderRadius: 12,
              borderWidth: 1,
              overflow: "hidden",
            }}
          >
            {expenses.map((expense, index) => (
              <View key={expense.id}>
                <ExpenseRow expense={expense} meId={meId} />
                {index < expenses.length - 1 ? <Divider /> : null}
              </View>
            ))}
          </View>
        ) : null}
      </View>
    </Screen>
  )
}
