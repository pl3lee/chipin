import { expenseCategories } from "@chipin/core/category"
import { todayISO } from "@chipin/core/date"
import {
  clearExpenseSearchFilters,
  clearExpenseSearchText,
  expenseSearchDateError,
  expenseSearchEmptyActions,
  expenseSearchIsFiltered,
  expenseSearchPeopleFilterLabel,
  expenseSearchPeopleHint,
} from "@chipin/core/expense-search"
import type { ListExpensesResponseBody } from "@chipin/core/generated/model"
import {
  listState,
  nextPageFailureKey,
  nextPageState,
} from "@chipin/core/list-state"
import {
  type InfiniteData,
  keepPreviousData,
  useInfiniteQuery,
} from "@tanstack/react-query"
import { File, Paths } from "expo-file-system"
import { useLocalSearchParams, useRouter } from "expo-router"
import * as Sharing from "expo-sharing"
import { type ComponentRef, useCallback, useRef, useState } from "react"
import { Pressable, View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"
import { ExpenseSearchList } from "@/components/expense-search/expense-search-list"
import { ExpenseFilterChips } from "@/components/expense-search/filter-chips"
import { ExpenseFilterSheet } from "@/components/expense-search/filter-sheet"
import { FiltersButton } from "@/components/expense-search/filters-button"
import { ExpenseSearchField } from "@/components/expense-search/search-field"
import { ScreenHeader } from "@/components/header"
import { HeaderAction } from "@/components/header-action"
import { ContentColumn } from "@/components/screen"
import { AppText } from "@/components/text"
import { useToast } from "@/components/toast"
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
  type ExpenseFilterNames,
  type ExpenseSearchDateField,
  expenseCsvParams,
  expenseFilterChips,
  expenseListParams,
  initialExpenseSearchState,
  removeExpenseFilter,
  updateExpenseSearchDates,
} from "@/lib/expense-search"
import { usePullToRefresh } from "@/lib/use-pull-to-refresh"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"
import { useSession } from "@/session/use-session"
import { useTheme } from "@/theme/use-theme"

const QUERY_DEBOUNCE_MS = 300

export default function ExpensesSearchScreen() {
  const router = useRouter()
  const toast = useToast()
  const { colors } = useTheme()
  const session = useSession()
  const routeParams = useLocalSearchParams<Record<string, string>>()
  const [search, setSearch] = useState(() =>
    initialExpenseSearchState(routeParams)
  )
  const { applied: filters, invalidDates } = search
  const [draftQuery, setDraftQuery] = useState(() => filters.q)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [peoplePicker, setPeoplePicker] = useState(false)
  const [datePicker, setDatePicker] = useState<{
    field: ExpenseSearchDateField
    value: string
  }>()
  const dateError = invalidDates && expenseSearchDateError(invalidDates)
  const queryTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const clearQueryTimer = useCallback(() => {
    if (queryTimer.current !== null) {
      clearTimeout(queryTimer.current)
      queryTimer.current = null
    }
  }, [])
  const scheduleQuery = useCallback(
    (value: string) => {
      clearQueryTimer()
      queryTimer.current = setTimeout(() => {
        queryTimer.current = null
        setSearch((current) =>
          current.applied.q === value
            ? current
            : { ...current, applied: { ...current.applied, q: value } }
        )
      }, QUERY_DEBOUNCE_MS)
    },
    [clearQueryTimer]
  )
  const changeQuery = (value: string) => {
    setDraftQuery(value)
    scheduleQuery(value)
  }
  const attachRoot = useCallback(
    (node: ComponentRef<typeof SafeAreaView> | null) => {
      if (node === null) {
        clearQueryTimer()
      }
    },
    [clearQueryTimer]
  )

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
    queryKey: expenseQueryKey,
    subscribed,
  })

  const expenses = (expensesQuery.data?.pages ?? []).flatMap(
    (page) => page.expenses ?? []
  )
  const state = listState({
    count: expenses.length,
    hasData: expensesQuery.data !== undefined,
    isError: expensesQuery.isError,
    isPlaceholderData: expensesQuery.isPlaceholderData,
  })
  const nextCursor = expensesQuery.data?.pages.at(-1)?.next_cursor ?? null
  const [failedCursor, setFailedCursor] = useState<string | null>(null)
  const latchKey = nextPageFailureKey(expenseQueryKey, nextCursor)
  const pagination = nextPageState({
    failedCursor,
    isFetchNextPageError: expensesQuery.isFetchNextPageError,
    isFetchingNextPage: expensesQuery.isFetchingNextPage,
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

  const mergedFilters = { ...filters, q: draftQuery }
  const sheetFilters = invalidDates
    ? {
        ...mergedFilters,
        dateFrom: invalidDates.dateFrom,
        dateTo: invalidDates.dateTo,
      }
    : mergedFilters
  const emptyActions = expenseSearchEmptyActions(mergedFilters)
  const clearSearch = () => {
    changeQuery("")
    setSearch((current) => ({
      ...current,
      applied: clearExpenseSearchText(current.applied),
    }))
  }
  const clearFilters = () =>
    setSearch({
      applied: clearExpenseSearchFilters(mergedFilters),
      invalidDates: null,
    })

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
        toast.show({ message: "This device has no share sheet." })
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
      toast.show({
        message: `Could not export expenses. ${describeError(caught)}`,
      })
    }
  }

  return (
    <SafeAreaView
      edges={["top", "left", "right", "bottom"]}
      ref={attachRoot}
      style={{ backgroundColor: colors.page, flex: 1 }}
    >
      <ContentColumn style={{ flex: 1 }}>
        <View style={{ gap: 12, paddingHorizontal: 20, paddingTop: 8 }}>
          <ScreenHeader
            onBack={goBack}
            right={
              <HeaderAction
                accessibilityLabel="Export CSV"
                disabled={dateError !== null}
                name="share-outline"
                onPress={() => void exportCsv()}
              />
            }
            title="All expenses"
          />

          <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
            <ExpenseSearchField onChangeText={changeQuery} value={draftQuery} />
            <FiltersButton
              count={chips.length}
              onPress={() => setFiltersOpen(true)}
            />
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}>
            <AppText tone="muted" variant="caption">
              {expenseSearchPeopleHint}
            </AppText>
            <Pressable
              accessibilityLabel={expenseSearchPeopleFilterLabel}
              accessibilityRole="button"
              hitSlop={8}
              onPress={() => {
                setPeoplePicker(true)
                setFiltersOpen(true)
              }}
              style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
            >
              <AppText tone="accent" variant="caption">
                {expenseSearchPeopleFilterLabel}
              </AppText>
            </Pressable>
          </View>
          <ExpenseFilterChips
            chips={chips}
            onClear={clearFilters}
            onRemove={(key) =>
              setSearch((current) => ({
                applied: removeExpenseFilter(
                  { ...current.applied, q: draftQuery },
                  key
                ),
                invalidDates: key === "dateRange" ? null : current.invalidDates,
              }))
            }
          />
        </View>

        {dateError ? (
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              gap: 4,
              marginHorizontal: 20,
              marginTop: 4,
            }}
          >
            <AppText tone="owe" variant="small">
              {dateError}
            </AppText>
            <Pressable
              accessibilityLabel="Edit dates"
              accessibilityHint={dateError}
              accessibilityRole="button"
              hitSlop={8}
              onPress={() => {
                if (invalidDates) {
                  setDatePicker({
                    field: invalidDates.field,
                    value: invalidDates[invalidDates.field],
                  })
                }
                setFiltersOpen(true)
              }}
              style={({ pressed }) => ({
                justifyContent: "center",
                minHeight: 44,
                opacity: pressed ? 0.6 : 1,
              })}
            >
              <AppText tone="accent" variant="small">
                Edit dates
              </AppText>
            </Pressable>
          </View>
        ) : null}
        <ExpenseSearchList
          expenses={expenses}
          kind={filters.kind}
          meId={meId}
          nextPage={{
            failed: pagination.failed,
            fetching: pagination.fetching,
            retry: () => {
              setFailedCursor(null)
              void expensesQuery.fetchNextPage()
            },
          }}
          onAddExpense={() => router.push("/expense/new")}
          onClearSearch={emptyActions.clearSearch ? clearSearch : undefined}
          onEndReached={() => {
            if (
              expensesQuery.hasNextPage &&
              !expensesQuery.isFetchingNextPage &&
              !pagination.blocked &&
              !expensesQuery.isFetchNextPageError
            ) {
              void expensesQuery.fetchNextPage()
            }
          }}
          refresh={refresh}
          showFilteredEmpty={expenseSearchIsFiltered(filters)}
          state={state}
        />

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
          filters={sheetFilters}
          initialDateField={datePicker}
          initialPicker={peoplePicker ? "person" : undefined}
          onChange={(patch) =>
            setSearch((current) => ({
              ...current,
              applied: { ...current.applied, ...patch, q: draftQuery },
            }))
          }
          onClear={clearFilters}
          onDateChange={(field, value) =>
            setSearch((current) =>
              updateExpenseSearchDates(current, field, value)
            )
          }
          onClose={() => {
            setFiltersOpen(false)
            setPeoplePicker(false)
            setDatePicker(undefined)
          }}
          visible={filtersOpen}
        />
      </ContentColumn>
    </SafeAreaView>
  )
}
