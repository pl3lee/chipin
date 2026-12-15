import type { Expense } from "@chipin/core/generated/model"
import { listState } from "@chipin/core/list-state"
import { ActivityIndicator, SectionList, View } from "react-native"
import { Button } from "@/components/button"
import { Divider } from "@/components/divider"
import { EmptyState } from "@/components/empty-state"
import { ExpenseRow, ExpenseRowSkeleton } from "@/components/expense-row"
import { SectionError } from "@/components/section-error"
import { SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { groupExpensesByMonth } from "@/lib/expense-search"
import type { PullToRefresh } from "@/lib/use-pull-to-refresh"
import { useTheme } from "@/theme/use-theme"

function ExpenseSearchListSkeleton() {
  const { colors } = useTheme()

  return (
    <View>
      <View style={{ backgroundColor: colors.page, paddingVertical: 8 }}>
        <SkeletonText variant="caption" width={90} />
      </View>
      {[0, 1, 2, 3, 4].map((line) => (
        <View key={`expense-skeleton-${line}`}>
          {line > 0 ? <Divider /> : null}
          <ExpenseRowSkeleton showGroup />
        </View>
      ))}
    </View>
  )
}

export function ExpenseSearchList({
  error,
  expenses,
  fetchingNext,
  hasData,
  hasNextPage,
  isLoading,
  isPending,
  meId,
  nextPageFailed,
  onAddExpense,
  onEndReached,
  onRetryNextPage,
  refresh,
  retrying,
  showFilteredEmpty,
}: {
  error: Error | null
  expenses: readonly Expense[]
  fetchingNext: boolean
  hasData: boolean
  hasNextPage: boolean
  isLoading: boolean
  isPending: boolean
  meId: string
  nextPageFailed: boolean
  onAddExpense: () => void
  onEndReached: () => void
  onRetryNextPage: () => void
  refresh: PullToRefresh
  retrying: boolean
  showFilteredEmpty: boolean
}) {
  const { colors } = useTheme()
  const pendingClaims = expenses.filter(
    (expense) => expense.needs_item_claim_confirmation
  )
  const sections = groupExpensesByMonth(
    expenses.filter((expense) => !expense.needs_item_claim_confirmation)
  ).map((group) => ({
    data: group.expenses,
    title: group.label,
  }))
  if (pendingClaims.length > 0) {
    sections.unshift({ data: pendingClaims, title: "Items to confirm" })
  }

  const state = listState({
    count: expenses.length,
    hasData,
    isError: error !== null,
    isLoading,
    isPending,
  })

  const empty = () => {
    if (state === "loading") {
      return (
        <View style={{ paddingTop: 8 }}>
          <ExpenseSearchListSkeleton />
        </View>
      )
    }
    if (state === "failed") {
      return (
        <View style={{ paddingTop: 8 }}>
          <SectionError
            onRetry={refresh.retry}
            retrying={retrying}
            section="expenses"
          />
        </View>
      )
    }
    if (showFilteredEmpty) {
      return (
        <EmptyState
          body="Try another search or clear the filters."
          title="No matching expenses."
        />
      )
    }

    return (
      <EmptyState
        actionLabel="Add expense"
        body="Add the first one and ChipIn keeps the balances straight."
        onAction={onAddExpense}
        title="No expenses yet."
      />
    )
  }

  return (
    <SectionList
      contentContainerStyle={{
        flexGrow: 1,
        paddingBottom: 32,
        paddingHorizontal: 20,
      }}
      ItemSeparatorComponent={() => <Divider />}
      key={refresh.scrollKey}
      keyExtractor={(item) => item.id}
      keyboardDismissMode="on-drag"
      keyboardShouldPersistTaps="handled"
      ListEmptyComponent={empty()}
      ListFooterComponent={
        fetchingNext ? (
          <View style={{ paddingVertical: 18 }}>
            <ActivityIndicator color={colors.accent} />
          </View>
        ) : nextPageFailed ? (
          <View style={{ alignItems: "center", gap: 10, paddingVertical: 18 }}>
            <AppText tone="muted" variant="small">
              Couldn't load more.
            </AppText>
            <Button
              label="Retry"
              onPress={onRetryNextPage}
              variant="secondary"
            />
          </View>
        ) : undefined
      }
      onEndReached={hasNextPage ? onEndReached : undefined}
      onEndReachedThreshold={0.5}
      refreshControl={refresh.control}
      renderItem={({ item }) => (
        <ExpenseRow expense={item} meId={meId} showGroup />
      )}
      renderSectionHeader={({ section }) => (
        <View style={{ backgroundColor: colors.page, paddingVertical: 8 }}>
          <AppText tone="muted" variant="caption">
            {section.title.toUpperCase()}
          </AppText>
        </View>
      )}
      sections={sections}
      stickySectionHeadersEnabled={false}
    />
  )
}
