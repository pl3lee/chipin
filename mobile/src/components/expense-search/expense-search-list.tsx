import {
  expenseSearchClearFiltersLabel,
  expenseSearchClearSearchLabel,
  expenseSearchEmptyDescription,
  expenseSearchEmptyTitle,
} from "@chipin/core/expense-search"
import type { Expense } from "@chipin/core/generated/model"
import type { ListState } from "@chipin/core/list-state"
import { ActivityIndicator, SectionList, View } from "react-native"
import { Button } from "@/components/button"
import { Divider } from "@/components/divider"
import { EmptyState } from "@/components/empty-state"
import { ExpenseRow, ExpenseRowSkeleton } from "@/components/expense-row"
import { LoadMoreError } from "@/components/load-more-error"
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

export type NextPageState = {
  failed: boolean
  fetching: boolean
  retry: () => void
}

export function ExpenseSearchList({
  expenses,
  meId,
  nextPage,
  onAddExpense,
  onClearFilters,
  onClearSearch,
  onEndReached,
  refresh,
  showFilteredEmpty,
  state,
}: {
  expenses: readonly Expense[]
  meId: string
  nextPage: NextPageState
  onAddExpense: () => void
  onClearFilters?: () => void
  onClearSearch?: () => void
  onEndReached: () => void
  refresh: PullToRefresh
  showFilteredEmpty: boolean
  state: ListState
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
            retrying={false}
            section="expenses"
          />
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
                  label={expenseSearchClearSearchLabel}
                  onPress={onClearSearch}
                  variant="secondary"
                />
              ) : null}
              {onClearFilters ? (
                <Button
                  label={expenseSearchClearFiltersLabel}
                  onPress={onClearFilters}
                  variant="secondary"
                />
              ) : null}
            </View>
          }
          body={expenseSearchEmptyDescription}
          title={expenseSearchEmptyTitle}
        />
      )
    }

    return (
      <EmptyState
        actionLabel="Add expense"
        body="Add the first one and ChipIn keeps the balances straight."
        onAction={onAddExpense}
        title="No expenses yet"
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
        nextPage.fetching ? (
          <View style={{ paddingVertical: 18 }}>
            <ActivityIndicator color={colors.accent} />
          </View>
        ) : nextPage.failed ? (
          <LoadMoreError onRetry={nextPage.retry} />
        ) : undefined
      }
      onEndReached={onEndReached}
      onEndReachedThreshold={0.5}
      refreshControl={refresh.control}
      renderItem={({ item }) => (
        <ExpenseRow expense={item} meId={meId} showGroup />
      )}
      renderSectionHeader={({ section }) => (
        <View
          style={{
            backgroundColor: colors.page,
            paddingBottom: 8,
            paddingTop: sections.indexOf(section) === 0 ? 24 : 8,
          }}
        >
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
