import {
  ActivityIndicator,
  RefreshControl,
  SectionList,
  View,
} from "react-native"

import { Divider } from "@/components/divider"
import { EmptyState } from "@/components/empty-state"
import { ErrorNotice } from "@/components/error-notice"
import { ExpenseRow } from "@/components/expense-row"
import { SkeletonList } from "@/components/skeleton"
import { AppText } from "@/components/text"
import type { Expense } from "@/generated/api/model"
import { describeError } from "@/lib/errors"
import { groupExpensesByMonth } from "@/lib/expense-search"
import { useTheme } from "@/theme/use-theme"

export function ExpenseSearchList({
  controlKey,
  error,
  expenses,
  fetchingNext,
  hasNextPage,
  isLoading,
  meId,
  onAddExpense,
  onEndReached,
  onRefresh,
  onRetry,
  refreshing,
  showFilteredEmpty,
}: {
  controlKey: number
  error: Error | null
  expenses: readonly Expense[]
  fetchingNext: boolean
  hasNextPage: boolean
  isLoading: boolean
  meId: string
  onAddExpense: () => void
  onEndReached: () => void
  onRefresh: () => void
  onRetry: () => void
  refreshing: boolean
  showFilteredEmpty: boolean
}) {
  const { colors } = useTheme()
  const sections = groupExpensesByMonth(expenses).map((group) => ({
    data: group.expenses,
    title: group.label,
  }))

  const empty = () => {
    if (isLoading) {
      return (
        <View style={{ paddingHorizontal: 20, paddingTop: 8 }}>
          <SkeletonList rows={5} />
        </View>
      )
    }
    if (error) {
      return (
        <View style={{ paddingHorizontal: 20, paddingTop: 8 }}>
          <ErrorNotice message={describeError(error)} onRetry={onRetry} />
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
      // Rows hang off the same gutter as the search field on the screen above.
      contentContainerStyle={{
        flexGrow: 1,
        paddingBottom: 32,
        paddingHorizontal: 6,
      }}
      ItemSeparatorComponent={() => (
        <View style={{ paddingHorizontal: 8 }}>
          <Divider />
        </View>
      )}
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
      refreshControl={
        <RefreshControl
          colors={[colors.accent]}
          key={controlKey}
          onRefresh={onRefresh}
          refreshing={refreshing}
          tintColor={colors.accent}
        />
      }
      renderItem={({ item }) => (
        <ExpenseRow expense={item} meId={meId} showGroup />
      )}
      renderSectionHeader={({ section }) => (
        <View
          style={{
            backgroundColor: colors.page,
            paddingHorizontal: 14,
            paddingVertical: 8,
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
