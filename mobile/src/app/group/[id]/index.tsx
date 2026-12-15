import type { ListExpensesResponseBody } from "@chipin/core/generated/model"
import { INVITE_COPY_FAILED } from "@chipin/core/group-invite"
import {
  GROUP_UNAVAILABLE_ACTION,
  GROUP_UNAVAILABLE_BODY,
  GROUP_UNAVAILABLE_TITLE,
} from "@chipin/core/group-unavailable"
import {
  listState,
  nextPageFailureKey,
  nextPageState,
} from "@chipin/core/list-state"
import { sectionState } from "@chipin/core/section-error"
import { type InfiniteData, useInfiniteQuery } from "@tanstack/react-query"
import * as Clipboard from "expo-clipboard"
import { useLocalSearchParams, useRouter } from "expo-router"
import { useEffect, useState } from "react"
import { ActivityIndicator, FlatList, Share, View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"
import { Button, ButtonSkeleton } from "@/components/button"
import { Divider } from "@/components/divider"
import { EmptyState } from "@/components/empty-state"
import { ErrorNotice } from "@/components/error-notice"
import { ExpenseRow, ExpenseRowSkeleton } from "@/components/expense-row"
import { ActionSheet } from "@/components/groups/action-sheet"
import { GroupInviteCard } from "@/components/groups/group-invite-card"
import {
  GroupKindIcon,
  GroupKindIconSkeleton,
} from "@/components/groups/group-kind-icon"
import {
  GroupPosition,
  GroupPositionSkeleton,
} from "@/components/groups/group-position"
import {
  GroupTotals,
  TotalsSectionSkeleton,
} from "@/components/groups/group-totals"
import { useGroupArchive } from "@/components/groups/use-group-archive"
import { ScreenHeader } from "@/components/header"
import { HeaderAction } from "@/components/header-action"
import { LoadMoreError } from "@/components/load-more-error"
import { Notice } from "@/components/notice"
import { contentColumn } from "@/components/screen"
import { SectionError } from "@/components/section-error"
import { SectionLabel, SectionLabelSkeleton } from "@/components/section-label"
import { exportExpensesCsv, shareCsv } from "@/components/settings/import-api"
import { SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"
import {
  getGetV1ExpensesQueryKey,
  getV1Expenses,
  useGetV1GroupsByGroupIdBalances,
  useGetV1Me,
} from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { describeError } from "@/lib/errors"
import { groupDebts } from "@/lib/group-debts"
import { groupKind } from "@/lib/group-kind"
import { pluralize } from "@/lib/plural"
import { useGroup } from "@/lib/use-group"
import { useGroupInviteUrl } from "@/lib/use-invite-url"
import { usePullToRefresh } from "@/lib/use-pull-to-refresh"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"
import { useTheme } from "@/theme/use-theme"

const EXPENSE_SKELETON_ROWS = [0, 1] as const

export default function GroupDetailScreen() {
  const router = useRouter()
  const { colors } = useTheme()
  const params = useLocalSearchParams<{ id: string; invite?: string }>()
  const groupId = typeof params.id === "string" ? params.id : ""

  const subscribed = useScreenSubscribed()
  const meQuery = useGetV1Me({ query: { subscribed } })
  const { group, query: groupQuery, unavailable } = useGroup(groupId)
  const balancesQuery = useGetV1GroupsByGroupIdBalances(groupId, undefined, {
    query: { subscribed },
  })
  const listParams = { group_id: groupId, prioritize_item_claims: true }
  const expenseQueryKey = [...getGetV1ExpensesQueryKey(listParams), "infinite"]
  const expensesQuery = useInfiniteQuery<
    ListExpensesResponseBody,
    Error,
    InfiniteData<ListExpensesResponseBody, string>,
    readonly unknown[],
    string
  >({
    getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
    initialPageParam: "",
    queryFn: async ({ pageParam, signal }) => {
      const response = await getV1Expenses(
        { ...listParams, cursor: pageParam === "" ? undefined : pageParam },
        { signal }
      )
      const body = successData<ListExpensesResponseBody>(response.data)
      if (!body) {
        throw new Error("Couldn't load expenses.")
      }
      return body
    },
    queryKey: expenseQueryKey,
    subscribed,
  })

  const me = successData(meQuery.data?.data)
  const meId = me?.id ?? ""
  const { setArchived } = useGroupArchive(group ?? { id: groupId, name: "" })
  const groupBalances = successData(balancesQuery.data?.data)
  const balancesSection = sectionState({
    data: groupBalances,
    isPending: balancesQuery.isPending,
    retry: () => void balancesQuery.refetch(),
    retrying: balancesQuery.isFetching,
  })
  const expenses = (expensesQuery.data?.pages ?? []).flatMap(
    (page) => page.expenses ?? []
  )
  const members = group?.members ?? []
  const inviteUrl = useGroupInviteUrl(group?.invite_url ?? "")

  const [menuOpen, setMenuOpen] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [message, setMessage] = useState<{
    text: string
    tone: "error" | "info" | "success"
  } | null>(null)

  const error = groupQuery.error ?? meQuery.error

  const refresh = usePullToRefresh([
    groupQuery.refetch,
    balancesQuery.refetch,
    expensesQuery.refetch,
    meQuery.refetch,
  ])

  const copyInvite = async () => {
    if (!group || !inviteUrl) {
      return
    }

    setMessage(null)
    try {
      await Clipboard.setStringAsync(inviteUrl)
      router.setParams({ invite: undefined })
      setMessage({ text: "Invite link copied.", tone: "success" })
    } catch {
      setMessage({
        text: INVITE_COPY_FAILED,
        tone: "error",
      })
    }
  }

  const shareInvite = async () => {
    if (!group || !inviteUrl) {
      return
    }

    setMessage(null)
    try {
      const result = await Share.share({
        message: inviteUrl,
      })
      if (result.action === Share.sharedAction) {
        router.setParams({ invite: undefined })
      }
    } catch (shareError) {
      setMessage({ text: describeError(shareError), tone: "error" })
    }
  }

  const exportCsv = async () => {
    if (!group || exporting) {
      return
    }
    setExporting(true)
    setMessage({ text: "Preparing CSV…", tone: "info" })
    let failed = false
    try {
      const { fileName, text } = await exportExpensesCsv(group.id)
      await shareCsv(fileName, text)
    } catch (error) {
      failed = true
      setMessage({
        text: describeError(error, "Could not export the CSV."),
        tone: "error",
      })
    } finally {
      setExporting(false)
      if (!failed) {
        setMessage(null)
      }
    }
  }

  const menuActions = group
    ? [
        {
          label: "Balances & totals",
          onPress: () => router.push(`/group/${group.id}/balances`),
        },
        {
          label: "Settings",
          onPress: () => router.push(`/group/${group.id}/settings`),
        },
        { label: "Copy invite link", onPress: () => void copyInvite() },
        { label: "Share invite link", onPress: () => void shareInvite() },
        {
          label: "Export CSV",
          onPress: () => void exportCsv(),
        },
        {
          label: "Import CSV",
          onPress: () =>
            router.push(
              `/settings/import-export?groupId=${encodeURIComponent(group.id)}`
            ),
        },
        group.archived_at
          ? {
              label: "Unarchive group",
              onPress: () => void setArchived(false),
            }
          : { label: "Archive group", onPress: () => void setArchived(true) },
      ]
    : []

  const loadingMore = expensesQuery.isFetchingNextPage
  const expenseState = listState({
    count: expenses.length,
    hasData: expensesQuery.data !== undefined,
    isError: expensesQuery.isError,
  })
  const nextCursor = expensesQuery.data?.pages.at(-1)?.next_cursor ?? null
  const [failedCursor, setFailedCursor] = useState<string | null>(null)
  const latchKey = nextPageFailureKey(expenseQueryKey, nextCursor)
  const pagination = nextPageState({
    failedCursor,
    isFetchNextPageError: expensesQuery.isFetchNextPageError,
    isFetchingNextPage: loadingMore,
    nextCursor,
    queryKey: expenseQueryKey,
  })

  useEffect(() => {
    const errorUpdatedAt = expensesQuery.errorUpdatedAt
    if (
      expensesQuery.isFetchNextPageError &&
      latchKey &&
      nextCursor &&
      errorUpdatedAt > 0
    ) {
      setFailedCursor((prev) => (prev === latchKey ? prev : latchKey))
    }
  }, [
    expensesQuery.isFetchNextPageError,
    expensesQuery.errorUpdatedAt,
    latchKey,
    nextCursor,
  ])

  const nextPage = {
    failed: pagination.failed,
    fetching: pagination.fetching,
    retry: () => {
      setFailedCursor(null)
      void expensesQuery.fetchNextPage()
    },
  }
  // A group with no expenses has nothing to total yet; the empty list says it.
  const showTotals = expensesQuery.isLoading || expenses.length > 0

  if (unavailable) {
    return (
      <SafeAreaView
        edges={["top", "left", "right", "bottom"]}
        style={{ backgroundColor: colors.page, flex: 1 }}
      >
        <View
          style={{
            ...contentColumn,
            gap: 20,
            paddingHorizontal: 20,
            paddingTop: 8,
          }}
        >
          <ScreenHeader onBack={() => router.back()} title="Group" />
          <EmptyState
            actionLabel={GROUP_UNAVAILABLE_ACTION}
            body={GROUP_UNAVAILABLE_BODY}
            onAction={() => router.replace("/(tabs)/groups")}
            title={GROUP_UNAVAILABLE_TITLE}
          />
        </View>
      </SafeAreaView>
    )
  }

  return (
    <SafeAreaView
      edges={["top", "left", "right", "bottom"]}
      style={{ backgroundColor: colors.page, flex: 1 }}
    >
      <FlatList
        contentContainerStyle={{
          ...contentColumn,
          paddingBottom: 40,
          paddingHorizontal: 20,
          paddingTop: 8,
        }}
        data={expenses}
        key={refresh.scrollKey}
        keyExtractor={(expense) => expense.id}
        ListEmptyComponent={
          expenseState === "loading" ? (
            <View>
              {EXPENSE_SKELETON_ROWS.map((row) => (
                <View key={`expense-skeleton-${row}`}>
                  {row > 0 ? <Divider /> : null}
                  <ExpenseRowSkeleton />
                </View>
              ))}
            </View>
          ) : expenseState === "failed" ? (
            <SectionError
              onRetry={() => void expensesQuery.refetch()}
              retrying={expensesQuery.isFetching}
              section="expenses"
            />
          ) : group && expenseState === "empty" ? (
            <EmptyState
              body="Add the first one for this group."
              title="No expenses yet."
            />
          ) : undefined
        }
        ListFooterComponent={
          loadingMore ? (
            <View style={{ paddingVertical: 18 }}>
              <ActivityIndicator color={colors.accent} />
            </View>
          ) : nextPage.failed ? (
            <LoadMoreError onRetry={nextPage.retry} />
          ) : undefined
        }
        ListHeaderComponent={
          <View style={{ gap: 20 }}>
            <ScreenHeader
              onBack={() => router.back()}
              right={
                group ? (
                  <HeaderAction
                    accessibilityLabel="More group actions"
                    name="ellipsis-horizontal"
                    onPress={() => setMenuOpen(true)}
                  />
                ) : undefined
              }
              title={group?.name ?? "Group"}
            />

            {group ? (
              <View
                style={{ alignItems: "center", flexDirection: "row", gap: 10 }}
              >
                <GroupKindIcon kind={group.kind} size="sm" />
                <AppText style={{ flex: 1 }} tone="muted" variant="small">
                  {groupKind(group.kind).label} ·{" "}
                  {pluralize(members.length, "person", "people")}
                  {group.archived_at ? " · Archived" : ""}
                </AppText>
              </View>
            ) : null}

            {groupQuery.isLoading && !group ? (
              <View style={{ gap: 20 }}>
                <View
                  style={{
                    alignItems: "center",
                    flexDirection: "row",
                    gap: 10,
                  }}
                >
                  <GroupKindIconSkeleton size="sm" />
                  <View style={{ flex: 1 }}>
                    <SkeletonText variant="small" width="55%" />
                  </View>
                </View>

                <GroupPositionSkeleton />

                <ButtonSkeleton />

                <View style={{ flexDirection: "row", gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <ButtonSkeleton />
                  </View>
                  <View style={{ flex: 1 }}>
                    <ButtonSkeleton />
                  </View>
                </View>

                <TotalsSectionSkeleton compact />

                <SectionLabelSkeleton width={64} />
              </View>
            ) : null}

            {error ? (
              <ErrorNotice
                message={describeError(error)}
                onRetry={refresh.retry}
              />
            ) : null}

            {group ? (
              <>
                {balancesSection.state === "loading" ? (
                  <GroupPositionSkeleton />
                ) : balancesSection.state === "failed" ? (
                  <SectionError
                    onRetry={balancesSection.retry}
                    retrying={balancesSection.retrying}
                    section="balances"
                  />
                ) : (
                  <GroupPosition
                    debts={groupDebts(balancesSection.data.debts)}
                    meId={meId}
                    onShowAll={() => router.push(`/group/${group.id}/balances`)}
                  />
                )}

                {params.invite === "1" ? (
                  <GroupInviteCard
                    onShare={() => void shareInvite()}
                    placeholderNames={members
                      .filter((member) => member.is_placeholder)
                      .map((member) => member.name)}
                  />
                ) : null}

                <Button
                  label="Add expense"
                  onPress={() =>
                    router.push(
                      `/expense/new?groupId=${encodeURIComponent(group.id)}`
                    )
                  }
                />

                {/* With nothing in the ledger, settling up and searching have
                    nothing to act on, so the empty state keeps one way in. */}
                {showTotals ? (
                  <View style={{ flexDirection: "row", gap: 10 }}>
                    <Button
                      label="Settle up"
                      onPress={() =>
                        router.push(
                          `/settle-up?groupId=${encodeURIComponent(group.id)}`
                        )
                      }
                      style={{ flex: 1 }}
                      variant="secondary"
                    />
                    <Button
                      label="Search"
                      onPress={() =>
                        router.push(
                          `/expenses?groupId=${encodeURIComponent(group.id)}`
                        )
                      }
                      style={{ flex: 1 }}
                      variant="secondary"
                    />
                  </View>
                ) : null}

                {message ? (
                  <Notice message={message.text} tone={message.tone} />
                ) : null}

                {showTotals ? (
                  <View>
                    <SectionLabel>Totals</SectionLabel>
                    <GroupTotals compact groupId={group.id} />
                  </View>
                ) : null}

                <SectionLabel>Expenses</SectionLabel>
              </>
            ) : null}
          </View>
        }
        onEndReached={() => {
          if (
            expensesQuery.hasNextPage &&
            !loadingMore &&
            !pagination.blocked &&
            !expensesQuery.isFetchNextPageError
          ) {
            void expensesQuery.fetchNextPage()
          }
        }}
        onEndReachedThreshold={0.5}
        refreshControl={refresh.control}
        renderItem={({ item, index }) => (
          <View>
            {index > 0 ? <Divider /> : null}
            <ExpenseRow expense={item} meId={meId} />
          </View>
        )}
      />

      <ActionSheet
        actions={menuActions}
        onClose={() => setMenuOpen(false)}
        title={group?.name}
        visible={menuOpen}
      />
    </SafeAreaView>
  )
}
