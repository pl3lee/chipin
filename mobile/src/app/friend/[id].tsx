import { Ionicons } from "@expo/vector-icons"
import { useQueryClient } from "@tanstack/react-query"
import { useLocalSearchParams, useRouter } from "expo-router"
import { useRef, useState } from "react"
import { Alert, Platform, Pressable, View } from "react-native"

import { Avatar } from "@/components/avatar"
import { Button } from "@/components/button"
import { ConvertedAmount } from "@/components/conversion/converted-amount"
import { Divider } from "@/components/divider"
import { EmptyState } from "@/components/empty-state"
import { ErrorNotice } from "@/components/error-notice"
import { ExpenseRow } from "@/components/expense-row"
import { ScreenHeader } from "@/components/header"
import { Money } from "@/components/money"
import { FriendFormSheet } from "@/components/people/friend-form-sheet"
import { Sheet } from "@/components/people/sheet"
import { Screen } from "@/components/screen"
import { SkeletonList } from "@/components/skeleton"
import { AppText } from "@/components/text"
import {
  useDeleteV1FriendsByPersonId,
  useGetV1Expenses,
  useGetV1FriendsByPersonIdBalance,
  useGetV1Me,
  usePostV1Reminders,
} from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { shouldOfferConversion } from "@/lib/conversion"
import { describeError } from "@/lib/errors"
import { friendBalanceClaims, friendBalanceLines } from "@/lib/friend-balance"
import { DEFAULT_CURRENCY } from "@/lib/money"
import { shortName } from "@/lib/person"
import { createSheetPresses } from "@/lib/sheet-presses"
import { usePullToRefresh } from "@/lib/use-pull-to-refresh"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"
import { useStackedRows } from "@/theme/layout"
import { useTheme } from "@/theme/use-theme"

export default function FriendScreen() {
  const router = useRouter()
  const queryClient = useQueryClient()
  const { colors } = useTheme()
  const stacked = useStackedRows()
  const params = useLocalSearchParams<{ id: string }>()
  const personId = typeof params.id === "string" ? params.id : ""

  const subscribed = useScreenSubscribed()
  const meQuery = useGetV1Me({ query: { subscribed } })
  const balanceQuery = useGetV1FriendsByPersonIdBalance(personId, {
    query: { subscribed },
  })
  const expensesQuery = useGetV1Expenses(
    { limit: "50", person_id: personId },
    { query: { subscribed } }
  )
  const remindMutation = usePostV1Reminders()
  const deleteFriend = useDeleteV1FriendsByPersonId()

  const [moreOpen, setMoreOpen] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const morePresses = useRef(createSheetPresses(Platform.OS))

  const me = successData(meQuery.data?.data)
  const meId = me?.id ?? ""
  const body = successData(balanceQuery.data?.data)
  const expenses = successData(expensesQuery.data?.data)?.expenses ?? []
  const error = balanceQuery.error ?? expensesQuery.error

  const closeMore = () => setMoreOpen(false)

  const close = () => {
    if (router.canGoBack()) {
      router.back()
      return
    }
    router.replace("/(tabs)/friends")
  }

  const { onRefresh, refreshing } = usePullToRefresh([
    balanceQuery.refetch,
    expensesQuery.refetch,
    meQuery.refetch,
  ])

  const remind = async () => {
    if (!body) {
      return
    }
    try {
      await remindMutation.mutateAsync({ data: { person_id: body.person.id } })
      await queryClient.invalidateQueries()
      Alert.alert(
        "Reminder sent",
        `${body.person.name} will see it in their activity.`
      )
    } catch (caught) {
      Alert.alert("Could not send the reminder", describeError(caught))
    }
  }

  const remove = async () => {
    if (!body) {
      return
    }
    try {
      await deleteFriend.mutateAsync({ personId: body.person.id })
      await queryClient.invalidateQueries()
      Alert.alert("Removed", `${body.person.name} is no longer a friend.`)
      close()
    } catch (caught) {
      Alert.alert("Could not remove this friend", describeError(caught))
    }
  }

  const confirmRemove = () => {
    if (!body) {
      return
    }
    Alert.alert(
      `Remove ${body.person.name}?`,
      "This removes the friendship. Shared groups and every expense stay exactly where they are.",
      [
        { style: "cancel", text: "Keep friend" },
        {
          onPress: () => void remove(),
          style: "destructive",
          text: "Remove friend",
        },
      ]
    )
  }

  if (!personId || (!balanceQuery.isLoading && !balanceQuery.error && !body)) {
    return (
      <Screen>
        <ScreenHeader onBack={close} title="Friend" />
        <EmptyState
          actionLabel="Back to friends"
          body="You may have removed them, or they are not in your friends list."
          onAction={close}
          title="Friend not found"
        />
      </Screen>
    )
  }

  const person = body?.person
  const canConvertDirect = shouldOfferConversion(
    body?.direct,
    me?.default_currency ?? DEFAULT_CURRENCY
  )
  const claims = friendBalanceClaims(body?.balances)
  const lines = body ? friendBalanceLines(body) : []
  const firstName = person ? shortName(person) : ""
  const settled = claims.length === 0

  return (
    <Screen onRefresh={onRefresh} refreshing={refreshing}>
      <ScreenHeader
        onBack={close}
        right={
          person ? (
            <Pressable
              accessibilityLabel="More actions"
              accessibilityRole="button"
              hitSlop={8}
              onPress={() => setMoreOpen(true)}
              style={({ pressed }) => ({
                alignItems: "center",
                height: 44,
                justifyContent: "center",
                opacity: pressed ? 0.6 : 1,
                width: 44,
              })}
            >
              <Ionicons
                color={colors.ink}
                name="ellipsis-horizontal"
                size={22}
              />
            </Pressable>
          ) : undefined
        }
        title={person?.name ?? "Friend"}
      />

      {balanceQuery.isLoading ? <SkeletonList rows={3} /> : null}

      {error ? (
        <ErrorNotice message={describeError(error)} onRetry={onRefresh} />
      ) : null}

      {person ? (
        <View style={{ gap: 10 }}>
          {/* The avatar lines up with the first line of the balance, so a claim
              that wraps onto a second line does not push it into the middle. */}
          <View
            style={{
              alignItems: stacked ? "flex-start" : "center",
              flexDirection: "row",
              gap: 12,
            }}
          >
            <Avatar
              id={person.id}
              isPlaceholder={person.is_placeholder}
              name={person.name}
              size={48}
            />
            <View style={{ flex: 1, gap: 3 }}>
              <AppText variant="body">
                {settled
                  ? firstName
                    ? `You're all settled up with ${firstName}.`
                    : "You're all settled up."
                  : claims.map((claim, index) => (
                      <AppText key={claim.currency} variant="body">
                        {index > 0 ? " and " : ""}
                        {claim.direction === "owed"
                          ? `${firstName} owes you`
                          : `you owe ${firstName}`}{" "}
                        <Money
                          amountMinor={Math.abs(claim.amountMinor)}
                          currency={claim.currency}
                          tone={claim.direction}
                        />
                      </AppText>
                    ))}
              </AppText>
              <ConvertedAmount converted={body?.converted} />
              {person.is_deleted ? (
                <AppText tone="muted" variant="caption">
                  This person deleted their account. The shared records and the
                  balance stay, and you can still record a payment.
                </AppText>
              ) : person.email ? (
                <AppText tone="muted" variant="caption">
                  {person.email}
                </AppText>
              ) : null}
            </View>
          </View>

          {lines.length > 0 ? (
            <View style={{ gap: 4 }}>
              {lines.map((line) => (
                <View key={line.groupId ?? "direct"} style={{ gap: 1 }}>
                  <AppText tone="muted" variant="small">
                    {line.groupName ?? "Direct"}:{" "}
                    {line.balances.map((balance, index) => (
                      <AppText
                        key={balance.currency}
                        tone="muted"
                        variant="small"
                      >
                        {index > 0 ? " · " : ""}
                        {balance.amount_minor > 0 ? "owes you " : "you owe "}
                        <Money
                          amountMinor={Math.abs(balance.amount_minor)}
                          currency={balance.currency}
                          tone={balance.amount_minor > 0 ? "owed" : "owe"}
                        />
                      </AppText>
                    ))}
                  </AppText>
                  <ConvertedAmount converted={line.converted} />
                </View>
              ))}
            </View>
          ) : null}

          <Button
            label="Settle up"
            onPress={() =>
              router.push({
                pathname: "/settle-up",
                params: { personId: person.id },
              })
            }
          />
        </View>
      ) : null}

      <View style={{ gap: 10 }}>
        <AppText variant="heading">Expenses</AppText>
        {expensesQuery.isLoading ? <SkeletonList rows={2} /> : null}
        {!expensesQuery.isLoading && expenses.length === 0 ? (
          <EmptyState
            body={
              firstName ? `Add one and it shows up for both of you.` : undefined
            }
            title={
              firstName
                ? `No expenses with ${firstName} yet.`
                : "No expenses yet."
            }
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
                {index > 0 ? <Divider /> : null}
                <ExpenseRow expense={expense} meId={meId} showGroup />
              </View>
            ))}
          </View>
        ) : null}
      </View>

      {person ? (
        <>
          <Sheet
            onClose={closeMore}
            onDismiss={morePresses.current.dismissed}
            title={person.name}
            visible={moreOpen}
          >
            {person.is_deleted ? null : (
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  morePresses.current.press(
                    () =>
                      router.push({
                        pathname: "/expense/new",
                        params: { friendId: person.id },
                      }),
                    closeMore
                  )
                }
                style={({ pressed }) => ({
                  alignItems: "center",
                  borderBottomColor: colors.border,
                  borderBottomWidth: 1,
                  flexDirection: "row",
                  gap: 12,
                  minHeight: 52,
                  opacity: pressed ? 0.6 : 1,
                })}
              >
                <Ionicons
                  color={colors.muted}
                  name="add-circle-outline"
                  size={20}
                />
                <AppText style={{ flex: 1 }}>
                  {firstName ? `Add expense with ${firstName}` : "Add expense"}
                </AppText>
              </Pressable>
            )}
            {canConvertDirect ? (
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  morePresses.current.press(
                    () =>
                      router.push({
                        pathname: "/convert",
                        params: { personId: person.id },
                      }),
                    closeMore
                  )
                }
                style={({ pressed }) => ({
                  alignItems: "center",
                  borderBottomColor: colors.border,
                  borderBottomWidth: 1,
                  flexDirection: "row",
                  gap: 12,
                  minHeight: 52,
                  opacity: pressed ? 0.6 : 1,
                })}
              >
                <Ionicons
                  color={colors.muted}
                  name="swap-horizontal-outline"
                  size={20}
                />
                <AppText style={{ flex: 1 }}>
                  Convert direct balance to one currency
                </AppText>
              </Pressable>
            ) : null}
            {person.is_deleted ? null : (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: remindMutation.isPending }}
                disabled={remindMutation.isPending}
                onPress={() =>
                  morePresses.current.press(() => void remind(), closeMore)
                }
                style={({ pressed }) => ({
                  alignItems: "center",
                  borderBottomColor: colors.border,
                  borderBottomWidth: 1,
                  flexDirection: "row",
                  gap: 12,
                  minHeight: 52,
                  opacity: remindMutation.isPending ? 0.5 : pressed ? 0.6 : 1,
                })}
              >
                <Ionicons
                  color={colors.muted}
                  name="notifications-outline"
                  size={20}
                />
                <AppText style={{ flex: 1 }}>
                  {remindMutation.isPending ? "Sending..." : "Remind"}
                </AppText>
              </Pressable>
            )}
            {person.is_placeholder ? (
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  morePresses.current.press(() => setEditOpen(true), closeMore)
                }
                style={({ pressed }) => ({
                  alignItems: "center",
                  borderBottomColor: colors.border,
                  borderBottomWidth: 1,
                  flexDirection: "row",
                  gap: 12,
                  minHeight: 52,
                  opacity: pressed ? 0.6 : 1,
                })}
              >
                <Ionicons
                  color={colors.muted}
                  name="create-outline"
                  size={20}
                />
                <AppText style={{ flex: 1 }}>Edit details</AppText>
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: deleteFriend.isPending }}
              disabled={deleteFriend.isPending}
              onPress={() =>
                morePresses.current.press(confirmRemove, closeMore)
              }
              style={({ pressed }) => ({
                alignItems: "center",
                flexDirection: "row",
                gap: 12,
                minHeight: 52,
                opacity: deleteFriend.isPending ? 0.5 : pressed ? 0.6 : 1,
              })}
            >
              <Ionicons color={colors.owe} name="trash-outline" size={20} />
              <AppText style={{ flex: 1 }} tone="owe">
                Remove friend
              </AppText>
            </Pressable>
          </Sheet>

          <FriendFormSheet
            onClose={() => setEditOpen(false)}
            person={person}
            visible={editOpen}
          />
        </>
      ) : null}
    </Screen>
  )
}
