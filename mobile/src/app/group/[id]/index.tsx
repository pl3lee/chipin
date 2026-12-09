import {
  type InfiniteData,
  useInfiniteQuery,
  useQueryClient,
} from "@tanstack/react-query"
import * as Clipboard from "expo-clipboard"
import { useLocalSearchParams, useRouter } from "expo-router"
import { useState } from "react"
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  Share,
  View,
} from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"

import { Button, ButtonSkeleton } from "@/components/button"
import { Divider } from "@/components/divider"
import { EmptyState } from "@/components/empty-state"
import { ErrorNotice } from "@/components/error-notice"
import { ExpenseRow, ExpenseRowSkeleton } from "@/components/expense-row"
import { ActionSheet } from "@/components/groups/action-sheet"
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
import { ScreenHeader } from "@/components/header"
import { HeaderAction } from "@/components/header-action"
import { Money } from "@/components/money"
import { Notice } from "@/components/notice"
import { contentColumn } from "@/components/screen"
import { SectionLabel, SectionLabelSkeleton } from "@/components/section-label"
import { SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"
import {
  getGetV1ExpensesQueryKey,
  getV1Expenses,
  useGetV1GroupsByGroupId,
  useGetV1GroupsByGroupIdBalances,
  useGetV1GroupsByGroupIdItemizedDrafts,
  useGetV1Me,
  usePostV1GroupsByGroupIdArchive,
  usePostV1GroupsByGroupIdUnarchive,
} from "@/generated/api/client"
import type { ListExpensesResponseBody } from "@/generated/api/model"
import { successData } from "@/lib/api-response"
import { describeError } from "@/lib/errors"
import { groupDebts } from "@/lib/group-debts"
import { groupErrorMessage, isNotFoundError } from "@/lib/group-error"
import { groupKind } from "@/lib/group-kind"
import { pluralize } from "@/lib/plural"
import { usePullToRefresh } from "@/lib/use-pull-to-refresh"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"
import { useTheme } from "@/theme/use-theme"

const EXPENSE_SKELETON_ROWS = [0, 1] as const

export default function GroupDetailScreen() {
  const router = useRouter()
  const { colors } = useTheme()
  const queryClient = useQueryClient()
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
  const draftsQuery = useGetV1GroupsByGroupIdItemizedDrafts(groupId, {
    query: { enabled: Boolean(groupId), subscribed },
  })
  const archive = usePostV1GroupsByGroupIdArchive()
  const unarchive = usePostV1GroupsByGroupIdUnarchive()

  const listParams = { group_id: groupId }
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
    queryKey: [...getGetV1ExpensesQueryKey(listParams), "infinite"],
    subscribed,
  })

  const me = successData(meQuery.data?.data)
  const meId = me?.id ?? ""
  const group = successData(groupQuery.data?.data)
  const groupBalances = successData(balancesQuery.data?.data)
  const expenses = (expensesQuery.data?.pages ?? []).flatMap(
    (page) => page.expenses ?? []
  )
  const members = group?.members ?? []
  const drafts = successData(draftsQuery.data?.data)?.drafts ?? []

  const [menuOpen, setMenuOpen] = useState(false)
  const [message, setMessage] = useState<{
    text: string
    tone: "error" | "success"
  } | null>(null)

  const error =
    groupQuery.error ??
    balancesQuery.error ??
    expensesQuery.error ??
    meQuery.error

  const refresh = usePullToRefresh([
    groupQuery.refetch,
    balancesQuery.refetch,
    expensesQuery.refetch,
    draftsQuery.refetch,
    meQuery.refetch,
  ])

  const copyInvite = async () => {
    if (!group) {
      return
    }

    setMessage(null)
    try {
      await Clipboard.setStringAsync(group.invite_url)
      setMessage({ text: "Invite link copied.", tone: "success" })
    } catch {
      setMessage({
        text: "Could not copy the link. Open Settings to copy it.",
        tone: "error",
      })
    }
  }

  const shareInvite = async () => {
    if (!group) {
      return
    }

    setMessage(null)
    try {
      await Share.share({ message: group.invite_url })
    } catch (shareError) {
      setMessage({ text: groupErrorMessage(shareError), tone: "error" })
    }
  }

  const setArchived = async (archived: boolean) => {
    if (!group) {
      return
    }

    setMessage(null)
    try {
      if (archived) {
        await archive.mutateAsync({ groupId: group.id })
      } else {
        await unarchive.mutateAsync({ groupId: group.id })
      }
      void queryClient.invalidateQueries()
      setMessage({
        text: archived ? "Group archived." : "Group unarchived.",
        tone: "success",
      })
    } catch (archiveError) {
      setMessage({ text: groupErrorMessage(archiveError), tone: "error" })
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
          onPress: () =>
            router.push(
              `/settings/import-export?groupId=${encodeURIComponent(group.id)}`
            ),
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

  const isLoading = groupQuery.isLoading || balancesQuery.isLoading
  const loadingMore = expensesQuery.isFetchingNextPage
  // A group with no expenses has nothing to total yet; the empty list says it.
  const showTotals = expensesQuery.isLoading || expenses.length > 0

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
          expensesQuery.isLoading ? (
            <View>
              {EXPENSE_SKELETON_ROWS.map((row) => (
                <View key={`expense-skeleton-${row}`}>
                  {row > 0 ? <Divider /> : null}
                  <ExpenseRowSkeleton />
                </View>
              ))}
            </View>
          ) : group ? (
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

            {isLoading && !group ? (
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

            {error && !isNotFoundError(error) ? (
              <ErrorNotice
                message={describeError(error)}
                onRetry={refresh.retry}
              />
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
                {balancesQuery.isLoading ? (
                  <GroupPositionSkeleton />
                ) : (
                  <GroupPosition
                    debts={groupDebts(groupBalances?.debts)}
                    meId={meId}
                    onShowAll={() => router.push(`/group/${group.id}/balances`)}
                  />
                )}

                <Button
                  label="Add expense"
                  onPress={() =>
                    router.push(
                      `/expense/new?groupId=${encodeURIComponent(group.id)}`
                    )
                  }
                />

                {drafts.length > 0 ? (
                  <View style={{ gap: 6 }}>
                    <SectionLabel>Waiting for claims</SectionLabel>
                    {drafts.map((draft) => (
                      <Pressable
                        accessibilityRole="button"
                        key={draft.id}
                        onPress={() =>
                          router.push({
                            pathname: "/group/[id]/itemized-draft/[draftId]",
                            params: { id: groupId, draftId: draft.id },
                          })
                        }
                        style={{
                          alignItems: "center",
                          borderBottomColor: colors.border,
                          borderBottomWidth: 1,
                          flexDirection: "row",
                          gap: 8,
                          minHeight: 48,
                        }}
                      >
                        <View style={{ flex: 1 }}>
                          <AppText>{draft.description}</AppText>
                          <AppText tone="muted" variant="caption">
                            {draft.allocated_item_count} of {draft.items.length}{" "}
                            items allocated
                          </AppText>
                        </View>
                        <Money
                          currency={draft.currency}
                          amountMinor={draft.total_minor}
                          tone="ink"
                        />
                      </Pressable>
                    ))}
                  </View>
                ) : null}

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
          if (expensesQuery.hasNextPage && !loadingMore) {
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
