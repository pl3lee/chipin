import { expenseCategories } from "@chipin/core/category"
import { todayISO } from "@chipin/core/date"
import { expenseSearchDateError } from "@chipin/core/expense-search"
import type { ListExpensesResponseBody } from "@chipin/core/generated/model"
import {
  type InfiniteData,
  keepPreviousData,
  useInfiniteQuery,
} from "@tanstack/react-query"
import { File, Paths } from "expo-file-system"
import { useLocalSearchParams, useRouter } from "expo-router"
import * as Sharing from "expo-sharing"
import { useEffect, useState } from "react"
import { Alert, View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"
import { ErrorNotice } from "@/components/error-notice"
import { ExpenseSearchList } from "@/components/expense-search/expense-search-list"
import { ExpenseFilterChips } from "@/components/expense-search/filter-chips"
import { ExpenseFilterSheet } from "@/components/expense-search/filter-sheet"
import { FiltersButton } from "@/components/expense-search/filters-button"
import { ExpenseSearchField } from "@/components/expense-search/search-field"
import { ScreenHeader } from "@/components/header"
import { HeaderAction } from "@/components/header-action"
import { ContentColumn } from "@/components/screen"
import { AppText } from "@/components/text"
import {
  getGetV1ExpensesQueryKey,
  getGetV1ExportExpensesCsvUrl,
  getV1Expenses,
  useGetV1Categories,
  useGetV1Friends,
  useGetV1Groups,
  useGetV1Me,
} from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { describeError } from "@/lib/errors"
import {
  EMPTY_EXPENSE_SEARCH_FILTERS,
  type ExpenseFilterNames,
  expenseCsvParams,
  expenseFilterChips,
  expenseListParams,
  hasExpenseFilters,
  parseExpenseSearchParams,
  removeExpenseFilter,
} from "@/lib/expense-search"
import { usePullToRefresh } from "@/lib/use-pull-to-refresh"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"
import { useSession } from "@/session/use-session"
import { useTheme } from "@/theme/use-theme"

const QUERY_DEBOUNCE_MS = 300

export default function ExpensesSearchScreen() {
  const router = useRouter()
  const { colors } = useTheme()
  const session = useSession()
  const routeParams = useLocalSearchParams<Record<string, string>>()
  const [filters, setFilters] = useState(() =>
    parseExpenseSearchParams(routeParams)
  )
  const [draftQuery, setDraftQuery] = useState(() => filters.q)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const dateError = expenseSearchDateError(filters)

  useEffect(() => {
    const timer = setTimeout(() => {
      setFilters((current) =>
        current.q === draftQuery ? current : { ...current, q: draftQuery }
      )
    }, QUERY_DEBOUNCE_MS)

    return () => clearTimeout(timer)
  }, [draftQuery])

  const subscribed = useScreenSubscribed()
  const meQuery = useGetV1Me({ query: { subscribed } })
  const groupsQuery = useGetV1Groups(
    { include_archived: false },
    { query: { subscribed } }
  )
  const friendsQuery = useGetV1Friends({ query: { subscribed } })
  const categoriesQuery = useGetV1Categories({ query: { subscribed } })

  const me = successData(meQuery.data?.data)
  const meId = me?.id ?? ""
  const groups = successData(groupsQuery.data?.data)?.groups ?? []
  const friends = successData(friendsQuery.data?.data)?.friends ?? []
  const categories = successData(categoriesQuery.data?.data)?.categories ?? []

  const listParams = {
    ...expenseListParams(filters),
    prioritize_item_claims: true,
  }
  const expensesQuery = useInfiniteQuery<
    ListExpensesResponseBody,
    Error,
    InfiniteData<ListExpensesResponseBody, string>,
    readonly unknown[],
    string
  >({
    enabled: dateError === null,
    getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
    initialPageParam: "",
    placeholderData: keepPreviousData,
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

  const expenses = (expensesQuery.data?.pages ?? []).flatMap(
    (page) => page.expenses ?? []
  )

  const peopleNames = new Map<string, string>()
  for (const friend of friends) {
    peopleNames.set(friend.id, friend.name)
  }
  if (me) {
    peopleNames.set(me.id, "you")
  }

  const names: ExpenseFilterNames = {
    categories: new Map(
      categories.map((category) => [category.id, category.label])
    ),
    groups: new Map(groups.map((group) => [group.id, group.name])),
    people: peopleNames,
  }
  const chips = expenseFilterChips(filters, names)

  const applyFilters = (next: typeof filters) => {
    setFilters(next)
    if (next.q !== draftQuery) {
      setDraftQuery(next.q)
    }
  }
  const clearSearch = () => applyFilters({ ...filters, q: "" })
  const clearFilters = () =>
    applyFilters({ ...EMPTY_EXPENSE_SEARCH_FILTERS, q: draftQuery })

  const goBack = () => {
    if (router.canGoBack()) {
      router.back()
    } else {
      router.replace("/(tabs)")
    }
  }

  const refresh = usePullToRefresh([expensesQuery.refetch])

  const exportCsv = async () => {
    if (!session.origin || dateError) {
      return
    }

    try {
      if (!(await Sharing.isAvailableAsync())) {
        Alert.alert("Can't export expenses", "This device has no share sheet.")
        return
      }
      const uri = new URL(
        getGetV1ExportExpensesCsvUrl(expenseCsvParams(filters)),
        session.origin
      ).toString()
      const file = await File.downloadFileAsync(
        uri,
        new File(Paths.cache, `chipin-expenses-${todayISO()}.csv`),
        {
          headers: session.token
            ? { Authorization: `Bearer ${session.token}` }
            : undefined,
          idempotent: true,
        }
      )
      await Sharing.shareAsync(file.uri, {
        dialogTitle: "Expenses CSV",
        mimeType: "text/csv",
      })
    } catch (caught) {
      Alert.alert("Could not export expenses", describeError(caught))
    }
  }

  return (
    <SafeAreaView
      edges={["top", "left", "right", "bottom"]}
      style={{ backgroundColor: colors.page, flex: 1 }}
    >
      <ContentColumn style={{ flex: 1 }}>
        <View style={{ gap: 12, paddingHorizontal: 20, paddingTop: 8 }}>
          <ScreenHeader
            onBack={goBack}
            right={
              dateError ? undefined : (
                <HeaderAction
                  accessibilityLabel="Export CSV"
                  name="share-outline"
                  onPress={() => void exportCsv()}
                />
              )
            }
            title="All expenses"
          />

          <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
            <ExpenseSearchField
              onChangeText={setDraftQuery}
              value={draftQuery}
            />
            <FiltersButton
              count={chips.length}
              onPress={() => setFiltersOpen(true)}
            />
          </View>
          <AppText tone="muted" variant="caption">
            To find expenses by person, choose Person in Filters.
          </AppText>

          <ExpenseFilterChips
            chips={chips}
            onClear={clearFilters}
            onRemove={(key) =>
              applyFilters(
                removeExpenseFilter({ ...filters, q: draftQuery }, key)
              )
            }
          />
        </View>

        {dateError ? (
          <View style={{ margin: 20 }}>
            <ErrorNotice
              message={dateError}
              onRetry={() => setFiltersOpen(true)}
              retryLabel="Edit filters"
            />
          </View>
        ) : (
          <ExpenseSearchList
            error={expensesQuery.error}
            expenses={expenses}
            fetchingNext={expensesQuery.isFetchingNextPage}
            hasNextPage={expensesQuery.hasNextPage}
            isLoading={expensesQuery.isLoading}
            meId={meId}
            onAddExpense={() => router.push("/expense/new")}
            onClearFilters={chips.length > 0 ? clearFilters : undefined}
            onClearSearch={filters.q.trim() !== "" ? clearSearch : undefined}
            onEndReached={() => {
              if (
                expensesQuery.hasNextPage &&
                !expensesQuery.isFetchingNextPage
              ) {
                void expensesQuery.fetchNextPage()
              }
            }}
            refresh={refresh}
            showFilteredEmpty={hasExpenseFilters(filters)}
          />
        )}

        <ExpenseFilterSheet
          choices={{
            categories: expenseCategories(categories).map((category) => ({
              id: category.id,
              label: category.label,
            })),
            groups: groups.map((group) => ({
              id: group.id,
              label: group.name,
            })),
            people: [
              ...(me ? [{ id: me.id, label: "You" }] : []),
              ...friends.map((friend) => ({
                id: friend.id,
                label: friend.name,
              })),
            ],
          }}
          filters={{ ...filters, q: draftQuery }}
          onChange={applyFilters}
          onClose={() => setFiltersOpen(false)}
          visible={filtersOpen}
        />
      </ContentColumn>
    </SafeAreaView>
  )
}
