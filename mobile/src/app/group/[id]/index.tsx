import type { ListExpensesResponseBody } from "@chipin/core/generated/model"
import { INVITE_COPY_FAILED } from "@chipin/core/group-invite"
import { groupKind } from "@chipin/core/group-kind"
import { TOTALS_NO_EXPENSES_TITLE } from "@chipin/core/group-totals"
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
import { useState } from "react"
import { ActivityIndicator, FlatList, Share, View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"
import { Avatar } from "@/components/avatar"
import { Button, ButtonSkeleton } from "@/components/button"
import { Divider } from "@/components/divider"
import { EmptyState } from "@/components/empty-state"
import { ErrorNotice } from "@/components/error-notice"
import { ExpenseRow, ExpenseRowSkeleton } from "@/components/expense-row"
import { ActionSheet } from "@/components/groups/action-sheet"
import { GroupInviteCard } from "@/components/groups/group-invite-card"
import { GroupKindIconSkeleton } from "@/components/groups/group-kind-icon"
import {
  GroupPosition,
  GroupPositionSkeleton,
} from "@/components/groups/group-position"
import { shareGroupInvite } from "@/components/groups/share-group-invite"
import { useGroupArchive } from "@/components/groups/use-group-archive"
import { ScreenHeader } from "@/components/header"
import { HeaderAction } from "@/components/header-action"
import { LoadMoreError } from "@/components/load-more-error"
import { ReportFormSheet } from "@/components/report-form-sheet"
import { contentColumn } from "@/components/screen"
import { SectionError } from "@/components/section-error"
import { SectionLabel, SectionLabelSkeleton } from "@/components/section-label"
import { exportExpensesCsv, shareCsv } from "@/components/settings/import-api"
import { SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { useToast } from "@/components/toast"
import {
  getGetV1ExpensesQueryKey,
  getV1Expenses,
  useGetV1GroupsByGroupIdBalances,
  useGetV1Me,
} from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { describeError } from "@/lib/errors"
import { groupDebts } from "@/lib/group-debts"
import { pluralize } from "@/lib/plural"
import { useGroup } from "@/lib/use-group"
import { useGroupInviteUrl } from "@/lib/use-invite-url"
import { usePullToRefresh } from "@/lib/use-pull-to-refresh"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"
import { useTheme } from "@/theme/use-theme"

const EXPENSE_SKELETON_ROWS = [0, 1] as const

export default function GroupDetailScreen() {
  const router = useRouter()
  const toast = useToast()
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
  const [reportOpen, setReportOpen] = useState(false)
  const [exporting, setExporting] = useState(false)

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

    try {
      await Clipboard.setStringAsync(inviteUrl)
      router.setParams({ invite: undefined })
      toast.show({ check: true, message: "Invite link copied." })
    } catch {
      toast.show({ message: INVITE_COPY_FAILED })
    }
  }

  const shareInvite = async () => {
    if (!group || !inviteUrl) {
      return
    }

    try {
      const result = await shareGroupInvite(group.name, inviteUrl)
      if (result.action === Share.sharedAction) {
        router.setParams({ invite: undefined })
      }
    } catch (shareError) {
      toast.show({ message: describeError(shareError) })
    }
  }

  const exportCsv = async () => {
    if (!group || exporting) {
      return
    }
    setExporting(true)
    try {
      const { fileName, text } = await exportExpensesCsv(group.id)
      await shareCsv(fileName, text)
    } catch (error) {
      toast.show({
        message: describeError(error, "Could not export the CSV."),
      })
    } finally {
      setExporting(false)
    }
  }

  const menuActions = group
    ? [
        {
          label: "Balances & totals",
          onPress: () => router.push(`/group/${group.id}/balances`),
        },
        { label: "Report group", onPress: () => setReportOpen(true) },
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
  const failureCursor =
    expensesQuery.isFetchNextPageError &&
    latchKey !== null &&
    nextCursor !== null &&
    expensesQuery.errorUpdatedAt > 0
      ? latchKey
      : null
  const failureToken =
    failureCursor === null
      ? null
      : `${failureCursor}\u0000${expensesQuery.errorUpdatedAt}`
  const [seenFailureToken, setSeenFailureToken] = useState<string | null>(null)
  if (failureToken !== seenFailureToken) {
    setSeenFailureToken(failureToken)
    if (failureCursor !== null) {
      setFailedCursor(failureCursor)
    }
  }

  const nextPage = {
    failed: pagination.failed,
    fetching: pagination.fetching,
    retry: () => {
      setFailedCursor(null)
      void expensesQuery.fetchNextPage()
    },
  }
  const debts =
    balancesSection.state === "ready"
      ? groupDebts(balancesSection.data.debts)
      : []
  const hasDebts = debts.length > 0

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
              title={TOTALS_NO_EXPENSES_TITLE}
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
                  <View style={{ flexDirection: "row", gap: 4 }}>
                    <HeaderAction
                      accessibilityLabel="Search expenses"
                      name="search-outline"
                      onPress={() =>
                        router.push(
                          `/expenses?groupId=${encodeURIComponent(group.id)}`
                        )
                      }
                    />
                    <HeaderAction
                      accessibilityLabel="More actions"
                      name="ellipsis-horizontal"
                      onPress={() => setMenuOpen(true)}
                    />
                  </View>
                ) : undefined
              }
              title={group?.name ?? "Group"}
            />

            {group ? (
              <View
                style={{ alignItems: "center", flexDirection: "row", gap: 10 }}
              >
                <View style={{ flexDirection: "row", gap: 4 }}>
                  {members.slice(0, 3).map((member) => (
                    <Avatar
                      id={member.id}
                      isPlaceholder={member.is_placeholder}
                      key={member.id}
                      name={member.name}
                      size={26}
                    />
                  ))}
                </View>
                <AppText style={{ flex: 1 }} tone="muted" variant="small">
                  {pluralize(members.length, "person", "people")} ·{" "}
                  {groupKind(group.kind).label}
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

                {hasDebts ? (
                  <Button
                    label="Settle up"
                    onPress={() =>
                      router.push(
                        `/settle-up?groupId=${encodeURIComponent(group.id)}`
                      )
                    }
                    variant="secondary"
                  />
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
      {group ? (
        <ReportFormSheet
          kind="group"
          onClose={() => setReportOpen(false)}
          targetId={group.id}
          visible={reportOpen}
        />
      ) : null}
    </SafeAreaView>
  )
}
