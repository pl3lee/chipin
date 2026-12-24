import { canConvertBalances, toConvertedAmount } from "@chipin/core/conversion"
import {
  friendBalanceLines,
  friendBalanceSentenceParts,
  friendHistoryHasMore,
  friendRemindLabel,
  friendRemindLabelParts,
  friendSeeAllExpensesLabel,
  friendShortName,
  outstandingBalances,
} from "@chipin/core/friend"
import { listState } from "@chipin/core/list-state"
import { canRemind, PLACEHOLDER_STATUS_LABEL } from "@chipin/core/person"
import { Ionicons } from "@expo/vector-icons"
import { useQueryClient } from "@tanstack/react-query"
import { useLocalSearchParams, useRouter } from "expo-router"
import type { ComponentProps } from "react"
import { useState } from "react"
import { Pressable, View } from "react-native"
import { Avatar } from "@/components/avatar"
import { useSheetAction } from "@/components/bottom-sheet-modal"
import { Button, ButtonSkeleton } from "@/components/button"
import { ConfirmSheet } from "@/components/confirm-sheet"
import { ConvertedAmount } from "@/components/conversion/converted-amount"
import { Divider } from "@/components/divider"
import { EmptyState } from "@/components/empty-state"
import { ErrorNotice } from "@/components/error-notice"
import { ExpenseRow, ExpenseRowSkeleton } from "@/components/expense-row"
import { ScreenHeader } from "@/components/header"
import { HeaderAction } from "@/components/header-action"
import { Money } from "@/components/money"
import { FriendFormSheet } from "@/components/people/friend-form-sheet"
import { OriginalBalanceGroups } from "@/components/people/original-balance-groups"
import { Sheet } from "@/components/people/sheet"
import { ReportFormSheet } from "@/components/report-form-sheet"
import { Screen } from "@/components/screen"
import { SectionError } from "@/components/section-error"
import { SectionLabel } from "@/components/section-label"
import { SkeletonCircle, SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { useToast } from "@/components/toast"
import { useBlockPerson } from "@/components/use-block-person"
import {
  useDeleteV1FriendsByPersonId,
  useGetV1Blocks,
  useGetV1Expenses,
  useGetV1FriendsByPersonIdBalance,
  useGetV1Me,
  usePostV1Reminders,
} from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { describeError } from "@/lib/errors"
import { usePullToRefresh } from "@/lib/use-pull-to-refresh"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"
import { askPushPermission } from "@/notifications/push-devices"
import { useStackedRows } from "@/theme/layout"
import { useTheme } from "@/theme/use-theme"

const BALANCE_AVATAR_SIZE = 48
const EXPENSE_SKELETON_ROWS = [0, 1] as const

export default function FriendScreen() {
  const router = useRouter()
  const queryClient = useQueryClient()
  const toast = useToast()
  const stacked = useStackedRows()
  const { colors } = useTheme()
  const params = useLocalSearchParams<{ id: string }>()
  const personId = typeof params.id === "string" ? params.id : ""

  const subscribed = useScreenSubscribed()
  const meQuery = useGetV1Me({ query: { subscribed } })
  const balanceQuery = useGetV1FriendsByPersonIdBalance(personId, {
    query: { subscribed },
  })
  const blocksQuery = useGetV1Blocks()
  const { confirmBlock, unblock } = useBlockPerson()
  const expensesQuery = useGetV1Expenses(
    { limit: "50", person_id: personId },
    { query: { subscribed } }
  )
  const remindMutation = usePostV1Reminders()
  const deleteFriend = useDeleteV1FriendsByPersonId()

  const [moreOpen, setMoreOpen] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [removeOpen, setRemoveOpen] = useState(false)
  const [reportOpen, setReportOpen] = useState(false)

  const me = successData(meQuery.data?.data)
  const meId = me?.id ?? ""
  const body = successData(balanceQuery.data?.data)
  const history = successData(expensesQuery.data?.data)
  const expenses = history?.expenses ?? []
  const error = balanceQuery.error

  const closeMore = () => setMoreOpen(false)
  const addExpense = () =>
    router.push({ params: { friendId: personId }, pathname: "/expense/new" })

  const close = () => {
    if (router.canGoBack()) {
      router.back()
      return
    }
    router.replace("/(tabs)/friends")
  }

  const refresh = usePullToRefresh([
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
      toast.show({
        check: true,
        message: `Reminder sent to ${body.person.name}.`,
      })
      void askPushPermission()
    } catch (caught) {
      toast.show({
        message: `Could not send the reminder. ${describeError(caught)}`,
      })
    }
  }

  const remove = async () => {
    if (!body) {
      return
    }
    try {
      await deleteFriend.mutateAsync({ personId: body.person.id })
      await queryClient.invalidateQueries()
      toast.show({ message: `${body.person.name} is no longer a friend.` })
      close()
    } catch (caught) {
      toast.show({
        message: `Could not remove this friend. ${describeError(caught)}`,
      })
    }
  }

  const confirmRemove = () => {
    if (!body) {
      return
    }
    setRemoveOpen(true)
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

  const expenseState = listState({
    count: expenses.length,
    hasData: expensesQuery.data !== undefined,
    isError: expensesQuery.isError,
  })
  const person = body?.person
  const isBlocked = (successData(blocksQuery.data?.data)?.blocked ?? []).some(
    (item) => item.id === person?.id
  )
  const canConvertDirect = canConvertBalances(body?.direct)
  const lines = body ? friendBalanceLines(body) : []
  const firstName = person ? friendShortName(person) : ""
  const sentenceParts = friendBalanceSentenceParts(
    firstName,
    body?.balances,
    person?.name
  )
  const remindParts =
    person && canRemind(person)
      ? friendRemindLabelParts(firstName, body?.balances)
      : []
  const balances = outstandingBalances(body?.balances)
  const settled = balances.length === 0
  const mixed =
    balances.some((balance) => balance.amount_minor > 0) &&
    balances.some((balance) => balance.amount_minor < 0)
  const emptyHistoryTitle = firstName
    ? `No expenses with ${firstName} yet`
    : "No expenses yet"

  return (
    <Screen refresh={refresh}>
      <ScreenHeader
        onBack={close}
        right={
          person ? (
            <HeaderAction
              accessibilityLabel="More actions"
              name="ellipsis-horizontal"
              onPress={() => setMoreOpen(true)}
            />
          ) : undefined
        }
        title={person?.name ?? "Friend"}
      />

      {balanceQuery.isLoading ? (
        <View style={{ gap: 10 }}>
          <View
            style={{
              alignItems: stacked ? "flex-start" : "center",
              flexDirection: "row",
              gap: 12,
            }}
          >
            <SkeletonCircle size={BALANCE_AVATAR_SIZE} />
            <View style={{ flex: 1, gap: 3 }}>
              <SkeletonText width="75%" />
              <SkeletonText variant="caption" width="50%" />
            </View>
          </View>

          <SkeletonText variant="small" width="70%" />

          <ButtonSkeleton />
        </View>
      ) : null}

      {error ? (
        <ErrorNotice message={describeError(error)} onRetry={refresh.retry} />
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
              size={BALANCE_AVATAR_SIZE}
            />
            <View style={{ flex: 1, gap: 3 }}>
              {mixed ? (
                <>
                  <AppText tone="muted" variant="caption">
                    Original balances
                  </AppText>
                  <OriginalBalanceGroups balances={balances} variant="body" />
                </>
              ) : (
                <AppText variant="body">
                  {sentenceParts.map((part, index) =>
                    part.kind === "text" ? (
                      // biome-ignore lint/suspicious/noArrayIndexKey: sentence parts are in a fixed order
                      <AppText key={index} variant="body">
                        {part.text}
                      </AppText>
                    ) : (
                      <Money
                        // biome-ignore lint/suspicious/noArrayIndexKey: sentence parts are in a fixed order
                        key={index}
                        amountMinor={part.amountMinor}
                        currency={part.currency}
                        tone={part.direction}
                      />
                    )
                  )}
                </AppText>
              )}
              <ConvertedAmount
                converted={toConvertedAmount(body?.converted)}
                estimatedNet
              />
              {person.is_deleted ? (
                <AppText tone="muted" variant="caption">
                  This person deleted their account. The shared records and the
                  balance stay, and you can still record a payment.
                </AppText>
              ) : person.is_placeholder ? (
                <AppText tone="muted" variant="caption">
                  {person.email
                    ? `${person.email} · ${PLACEHOLDER_STATUS_LABEL}`
                    : PLACEHOLDER_STATUS_LABEL}
                </AppText>
              ) : person.email ? (
                <AppText tone="muted" variant="caption">
                  {person.email}
                </AppText>
              ) : null}
            </View>
          </View>

          {lines.length > 0 ? (
            <View style={{ gap: 4, paddingLeft: BALANCE_AVATAR_SIZE + 12 }}>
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
                  <ConvertedAmount converted={line.converted} estimatedNet />
                </View>
              ))}
            </View>
          ) : null}

          {person.is_deleted && settled ? null : (
            <View style={{ flexDirection: "row", gap: 8 }}>
              {settled ? null : (
                <View style={{ flex: 1 }}>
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
              )}
              {person.is_deleted ? null : (
                <View style={{ flex: 1 }}>
                  <Button
                    label="Add expense"
                    onPress={addExpense}
                    variant={settled ? "primary" : "secondary"}
                  />
                </View>
              )}
            </View>
          )}
          {remindParts.length > 0 ? (
            <Pressable
              accessibilityLabel={
                friendRemindLabel(firstName, body?.balances) ?? undefined
              }
              accessibilityRole="button"
              accessibilityState={{ disabled: remindMutation.isPending }}
              disabled={remindMutation.isPending}
              onPress={() => void remind()}
              style={({ pressed }) => ({
                alignItems: "center",
                flexDirection: "row",
                gap: 8,
                minHeight: 44,
                opacity: pressed || remindMutation.isPending ? 0.6 : 1,
                paddingHorizontal: 4,
              })}
            >
              <Ionicons
                color={colors.accent}
                name="notifications-outline"
                size={20}
              />
              <AppText style={{ flex: 1 }} tone="accent" variant="body">
                {remindMutation.isPending
                  ? "Sending\u2026"
                  : remindParts.map((part, index) =>
                      part.kind === "text" ? (
                        // biome-ignore lint/suspicious/noArrayIndexKey: label parts are in a fixed order
                        <AppText key={index} tone="accent" variant="body">
                          {part.text}
                        </AppText>
                      ) : (
                        <Money
                          // biome-ignore lint/suspicious/noArrayIndexKey: label parts are in a fixed order
                          key={index}
                          amountMinor={part.amountMinor}
                          currency={part.currency}
                        />
                      )
                    )}
              </AppText>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      <View>
        <SectionLabel>Expenses</SectionLabel>
        {expenseState === "loading"
          ? EXPENSE_SKELETON_ROWS.map((row) => (
              <View key={`expense-skeleton-${row}`}>
                {row > 0 ? <Divider /> : null}
                <ExpenseRowSkeleton showGroup />
              </View>
            ))
          : null}
        {expenseState === "failed" ? (
          <SectionError
            onRetry={() => void expensesQuery.refetch()}
            retrying={expensesQuery.isFetching}
            section="expenses"
          />
        ) : null}
        {expenseState === "empty" ? (
          person && !person.is_deleted && settled ? (
            <EmptyState
              body="Add one with Add expense above and it shows up for both of you."
              title={emptyHistoryTitle}
            />
          ) : person && !person.is_deleted ? (
            <EmptyState
              actionLabel="Add expense"
              body="Add one and it shows up for both of you."
              onAction={addExpense}
              title={emptyHistoryTitle}
            />
          ) : (
            <EmptyState title={emptyHistoryTitle} />
          )
        ) : null}
        {expenses.map((expense, index) => (
          <View key={expense.id}>
            {index > 0 ? <Divider /> : null}
            <ExpenseRow expense={expense} meId={meId} showGroup />
          </View>
        ))}
        {friendHistoryHasMore(history) ? (
          <Button
            label={friendSeeAllExpensesLabel}
            onPress={() =>
              router.push({ params: { personId }, pathname: "/expenses" })
            }
            variant="secondary"
          />
        ) : null}
      </View>

      {person ? (
        <>
          <Sheet
            onClose={closeMore}
            showClose={false}
            title={person.name}
            visible={moreOpen}
          >
            {canConvertDirect ? (
              <FriendSheetRow
                icon="swap-horizontal-outline"
                label="Convert direct balances"
                onPress={() =>
                  router.push({
                    pathname: "/convert",
                    params: { personId: person.id },
                  })
                }
              />
            ) : null}
            {person.is_placeholder ? (
              <FriendSheetRow
                icon="create-outline"
                label="Edit details"
                onPress={() => setEditOpen(true)}
              />
            ) : null}
            {!person.is_placeholder &&
            !person.is_deleted &&
            person.id !== meId ? (
              <>
                <FriendSheetRow
                  icon="flag-outline"
                  label={`Report ${person.name}`}
                  onPress={() => setReportOpen(true)}
                />
                <FriendSheetRow
                  icon={isBlocked ? "person-add-outline" : "ban-outline"}
                  label={`${isBlocked ? "Unblock" : "Block"} ${person.name}`}
                  onPress={() =>
                    isBlocked
                      ? void unblock(person.id, person.name)
                      : confirmBlock(person.id, person.name)
                  }
                />
              </>
            ) : null}
            <FriendSheetRow
              destructive
              disabled={deleteFriend.isPending}
              icon="trash-outline"
              label="Remove friend"
              last
              onPress={confirmRemove}
            />
            <Button label="Cancel" onPress={closeMore} variant="secondary" />
          </Sheet>

          <FriendFormSheet
            onClose={() => setEditOpen(false)}
            person={person}
            visible={editOpen}
          />
          <ReportFormSheet
            displayName={person.name}
            kind="person"
            onClose={() => setReportOpen(false)}
            targetId={person.id}
            visible={reportOpen}
          />

          <ConfirmSheet
            cancelLabel="Keep friend"
            confirmLabel="Remove friend"
            destructive
            message="This removes the friendship. Shared groups and every expense stay exactly where they are."
            onCancel={() => setRemoveOpen(false)}
            onConfirm={() => void remove()}
            title={`Remove ${person.name}?`}
            visible={removeOpen}
          />
        </>
      ) : null}
    </Screen>
  )
}

function FriendSheetRow({
  destructive = false,
  disabled = false,
  icon,
  label,
  last = false,
  onPress,
}: {
  destructive?: boolean
  disabled?: boolean
  icon: ComponentProps<typeof Ionicons>["name"]
  label: string
  last?: boolean
  onPress: () => void
}) {
  const { colors } = useTheme()
  const runInSheet = useSheetAction()

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={() => runInSheet(onPress)}
      style={({ pressed }) => ({
        alignItems: "center",
        borderBottomColor: colors.border,
        borderBottomWidth: last ? 0 : 1,
        flexDirection: "row",
        gap: 12,
        minHeight: 52,
        opacity: disabled ? 0.5 : pressed ? 0.6 : 1,
      })}
    >
      <Ionicons
        color={destructive ? colors.owe : colors.muted}
        name={icon}
        size={20}
      />
      <AppText style={{ flex: 1 }} tone={destructive ? "owe" : undefined}>
        {label}
      </AppText>
    </Pressable>
  )
}
