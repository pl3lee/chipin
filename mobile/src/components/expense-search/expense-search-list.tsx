import type { Expense } from "@chipin/core/generated/model"
import { ActivityIndicator, SectionList, View } from "react-native"
import { Button } from "@/components/button"
import { Divider } from "@/components/divider"
import { EmptyState } from "@/components/empty-state"
import { ErrorNotice } from "@/components/error-notice"
import { ExpenseRow, ExpenseRowSkeleton } from "@/components/expense-row"
import { SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { describeError } from "@/lib/errors"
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
  hasNextPage,
  isLoading,
  meId,
  onAddExpense,
  onClearFilters,
  onClearSearch,
  onEndReached,
  refresh,
  showFilteredEmpty,
}: {
  error: Error | null
  expenses: readonly Expense[]
  fetchingNext: boolean
  hasNextPage: boolean
  isLoading: boolean
  meId: string
  onAddExpense: () => void
  onClearFilters?: () => void
  onClearSearch?: () => void
  onEndReached: () => void
  refresh: PullToRefresh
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

  const empty = () => {
    if (isLoading) {
      return (
        <View style={{ paddingTop: 8 }}>
          <ExpenseSearchListSkeleton />
        </View>
      )
    }
    if (error) {
      return (
        <View style={{ paddingTop: 8 }}>
          <ErrorNotice message={describeError(error)} onRetry={refresh.retry} />
        </View>
      )
    }
    if (showFilteredEmpty) {
      return (
        <EmptyState
          actions={
            <View
              style={{
                flexDirection: "row",
                flexWrap: "wrap",
                justifyContent: "center",
                gap: 8,
              }}
            >
              {onClearSearch ? (
                <Button
                  label="Clear search"
                  onPress={onClearSearch}
                  variant="secondary"
                />
              ) : null}
              {onClearFilters ? (
                <Button
                  label="Clear filters"
                  onPress={onClearFilters}
                  variant="secondary"
                />
              ) : null}
            </View>
          }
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
