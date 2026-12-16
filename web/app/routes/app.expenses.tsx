import { expenseCategories } from "@chipin/core/category"
import {
  clearExpenseSearchFilters,
  clearExpenseSearchText,
  EXPENSE_KINDS,
  type ExpenseKind,
  type ExpenseSearchFilters,
  expenseSearchClearFiltersLabel,
  expenseSearchClearSearchLabel,
  expenseSearchDateError,
  expenseSearchEmptyActions,
  expenseSearchHasFilters,
  expenseSearchIsFiltered,
  expenseSearchPeopleFilterLabel,
  expenseSearchPeopleHint,
  expenseSearchPlaceholder,
  isExpenseKind,
} from "@chipin/core/expense-search"
import type {
  CategoryBody,
  GroupBody,
  MeResponseBody,
  Person,
} from "@chipin/core/generated/model"
import {
  Download,
  MoreHorizontal,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react"
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import { useSearchParams } from "react-router"

import { ExpenseList } from "~/components/expense-list"
import { Button } from "~/components/ui/button"
import { Checkbox } from "~/components/ui/checkbox"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu"
import { Input } from "~/components/ui/input"
import { nativeControlClassName } from "~/components/ui/native-field"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "~/components/ui/popover"
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "~/components/ui/sheet"
import {
  activeExpenseFilterChips,
  csvExportHref,
  type ExpenseFilterNames,
  expenseListFilters,
  expensesSearchParams,
  parseExpensesSearch,
  removeExpenseFilter,
} from "~/features/expenses/expenses-search"
import {
  useGetV1Categories,
  useGetV1Friends,
  useGetV1Groups,
  useGetV1Me,
} from "~/generated/api/client"
import { successData } from "~/lib/api-response"

const KIND_LABELS: Record<Exclude<ExpenseKind, "">, string> = {
  conversion: "Conversions",
  expense: "Expenses",
  payment: "Payments",
}

const KINDS: { label: string; value: ExpenseKind }[] = [
  { label: "Everything", value: "" },
  ...EXPENSE_KINDS.map((kind) => ({ label: KIND_LABELS[kind], value: kind })),
]

const filterLabelClassName = "block text-muted-foreground text-xs"

const PHONE_QUERY = "(max-width: 639px)"

const subscribePhone = (onChange: () => void) => {
  const media = window.matchMedia(PHONE_QUERY)
  media.addEventListener("change", onChange)
  return () => media.removeEventListener("change", onChange)
}

const phoneSnapshot = () =>
  typeof window !== "undefined" && window.matchMedia(PHONE_QUERY).matches

const useIsPhone = () =>
  useSyncExternalStore(subscribePhone, phoneSnapshot, () => false)

type OnFilterChange = (patch: Partial<ExpenseSearchFilters>) => void

function FilterFields({
  categories,
  dateError,
  filters,
  friends,
  groups,
  me,
  personSelectRef,
  stacked,
  update,
}: {
  categories: readonly CategoryBody[]
  dateError: string | null
  filters: ExpenseSearchFilters
  friends: readonly Person[]
  groups: readonly GroupBody[]
  me: MeResponseBody | null | undefined
  personSelectRef: React.RefObject<HTMLSelectElement | null>
  stacked: boolean
  update: OnFilterChange
}) {
  return (
    <div className={stacked ? "space-y-3" : "space-y-2"}>
      <label className="block space-y-1">
        <span className={filterLabelClassName}>Group</span>
        <select
          className={nativeControlClassName}
          onChange={(event) => update({ groupId: event.target.value })}
          value={filters.groupId}
        >
          <option value="">All groups</option>
          {groups.map((group) => (
            <option key={group.id} value={group.id}>
              {group.name}
            </option>
          ))}
        </select>
      </label>

      <label className="block space-y-1">
        <span className={filterLabelClassName}>Person</span>
        <select
          className={nativeControlClassName}
          onChange={(event) => update({ personId: event.target.value })}
          ref={personSelectRef}
          value={filters.personId}
        >
          <option value="">Anyone</option>
          {me ? <option value={me.id}>You</option> : null}
          {friends.map((friend) => (
            <option key={friend.id} value={friend.id}>
              {friend.name}
            </option>
          ))}
        </select>
      </label>

      <div className={stacked ? "grid gap-3" : "grid grid-cols-2 gap-2"}>
        <label className="block space-y-1">
          <span className={filterLabelClassName}>Category</span>
          <select
            className={nativeControlClassName}
            onChange={(event) => update({ category: event.target.value })}
            value={filters.category}
          >
            <option value="">Every category</option>
            {expenseCategories(categories).map((category) => (
              <option key={category.id} value={category.id}>
                {category.label}
              </option>
            ))}
          </select>
        </label>

        <label className="block space-y-1">
          <span className={filterLabelClassName}>Kind</span>
          <select
            className={nativeControlClassName}
            onChange={(event) => {
              const value = event.target.value
              update({
                kind: value === "" || isExpenseKind(value) ? value : "",
              })
            }}
            value={filters.kind}
          >
            {KINDS.map((kind) => (
              <option key={kind.value} value={kind.value}>
                {kind.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className={stacked ? "grid gap-3" : "grid grid-cols-2 gap-2"}>
        <label className="block space-y-1">
          <span className={filterLabelClassName}>From</span>
          <input
            aria-label="From date"
            className={nativeControlClassName}
            onChange={(event) => update({ dateFrom: event.target.value })}
            type="date"
            value={filters.dateFrom}
          />
        </label>
        <label className="block space-y-1">
          <span className={filterLabelClassName}>To</span>
          <input
            aria-label="To date"
            className={nativeControlClassName}
            onChange={(event) => update({ dateTo: event.target.value })}
            type="date"
            value={filters.dateTo}
          />
        </label>
      </div>
      {dateError ? (
        <p className="text-destructive text-sm" role="alert">
          {dateError}
        </p>
      ) : null}

      <span className="flex min-h-11 items-center gap-2 pt-1 text-sm">
        <Checkbox
          aria-label="Include deleted"
          checked={filters.includeDeleted}
          onCheckedChange={(checked) =>
            update({ includeDeleted: checked === true })
          }
        />
        Include deleted
      </span>
    </div>
  )
}

export default function AllExpensesRoute() {
  const [searchParams, setSearchParams] = useSearchParams()
  const filters = useMemo(
    () => parseExpensesSearch(searchParams),
    [searchParams]
  )
  const filtersRef = useRef(filters)
  useEffect(() => {
    filtersRef.current = filters
  }, [filters])
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [personShortcut, setPersonShortcut] = useState(false)
  const personSelectRef = useRef<HTMLSelectElement | null>(null)
  const isPhone = useIsPhone()

  const onFiltersOpenChange = (open: boolean) => {
    setFiltersOpen(open)
    if (!open) {
      setPersonShortcut(false)
    }
  }

  const openFilters = (fromPeopleHint: boolean) => {
    setPersonShortcut(fromPeopleHint)
    setFiltersOpen(true)
  }

  const groupsQuery = useGetV1Groups({ include_archived: false })
  const friendsQuery = useGetV1Friends()
  const meQuery = useGetV1Me()
  const categoriesQuery = useGetV1Categories()

  const groups = successData(groupsQuery.data?.data)?.groups ?? []
  const friends = successData(friendsQuery.data?.data)?.friends ?? []
  const me = successData(meQuery.data?.data)
  const categories = successData(categoriesQuery.data?.data)?.categories ?? []
  const listFilters = {
    ...expenseListFilters(filters),
    prioritize_item_claims: true,
  }

  const names = useMemo<ExpenseFilterNames>(() => {
    const people = new Map<string, string>()
    for (const friend of friends) {
      people.set(friend.id, friend.name)
    }
    if (me) {
      people.set(me.id, "you")
    }
    return {
      categories: new Map(
        categories.map((category) => [category.id, category.label])
      ),
      groups: new Map(groups.map((group) => [group.id, group.name])),
      people,
    }
  }, [categories, friends, groups, me])
  const chips = activeExpenseFilterChips(filters, names)
  const dateError = expenseSearchDateError(filters)

  const replaceFilters = (
    change: (current: ExpenseSearchFilters) => ExpenseSearchFilters
  ) => {
    const next = change(filtersRef.current)
    filtersRef.current = next
    setSearchParams(expensesSearchParams(next), {
      preventScrollReset: true,
      replace: true,
    })
  }

  const update = (patch: Partial<ExpenseSearchFilters>) =>
    replaceFilters((current) => ({ ...current, ...patch }))

  const clearFilters = () => replaceFilters(clearExpenseSearchFilters)
  const emptyActions = expenseSearchEmptyActions(filters)

  return (
    <div className="space-y-4 pt-6 pb-16 lg:pb-0">
      <h1 className="font-heading font-semibold text-3xl tracking-tight">
        All expenses
      </h1>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            aria-describedby="expense-search-hint"
            aria-label="Search expenses"
            className="h-11 pl-9"
            data-search-input
            onChange={(event) => update({ q: event.target.value })}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.currentTarget.blur()
              }
            }}
            placeholder={expenseSearchPlaceholder}
            value={filters.q}
          />
        </div>

        <div className="flex items-center gap-2">
          {isPhone ? (
            <Sheet onOpenChange={onFiltersOpenChange} open={filtersOpen}>
              <Button
                aria-expanded={filtersOpen}
                className="h-11 flex-1"
                onClick={() => openFilters(false)}
                type="button"
                variant="outline"
              >
                <SlidersHorizontal />
                Filters
                {chips.length > 0 ? (
                  <span className="inline-flex size-5 items-center justify-center rounded-full bg-primary font-medium text-[11px] text-primary-foreground">
                    {chips.length}
                  </span>
                ) : null}
              </Button>
              <SheetContent
                className="max-h-[85svh]"
                initialFocus={personShortcut ? personSelectRef : undefined}
                side="bottom"
              >
                <SheetHeader className="shrink-0">
                  <SheetTitle>Filters</SheetTitle>
                </SheetHeader>
                <SheetBody className="px-6">
                  <FilterFields
                    categories={categories}
                    dateError={dateError}
                    filters={filters}
                    friends={friends}
                    groups={groups}
                    me={me}
                    personSelectRef={personSelectRef}
                    stacked
                    update={update}
                  />
                </SheetBody>
                <SheetFooter className="flex-row gap-2 border-border border-t px-6">
                  <Button
                    className="flex-1 text-foreground"
                    disabled={!expenseSearchHasFilters(filters)}
                    onClick={clearFilters}
                    type="button"
                    variant="ghost"
                  >
                    {expenseSearchClearFiltersLabel}
                  </Button>
                  <Button
                    className="flex-1"
                    onClick={() => onFiltersOpenChange(false)}
                    type="button"
                  >
                    Show results
                  </Button>
                </SheetFooter>
              </SheetContent>
            </Sheet>
          ) : (
            <Popover onOpenChange={onFiltersOpenChange} open={filtersOpen}>
              <PopoverTrigger
                render={
                  <Button
                    aria-expanded={filtersOpen}
                    className="h-11"
                    type="button"
                    variant="outline"
                  />
                }
              >
                <SlidersHorizontal />
                Filters
                {chips.length > 0 ? (
                  <span className="inline-flex size-5 items-center justify-center rounded-full bg-primary font-medium text-[11px] text-primary-foreground">
                    {chips.length}
                  </span>
                ) : null}
              </PopoverTrigger>
              <PopoverContent
                align="end"
                className="w-80"
                initialFocus={personShortcut ? personSelectRef : undefined}
              >
                <FilterFields
                  categories={categories}
                  dateError={dateError}
                  filters={filters}
                  friends={friends}
                  groups={groups}
                  me={me}
                  personSelectRef={personSelectRef}
                  stacked={false}
                  update={update}
                />
                <div className="mt-2 border-border border-t pt-2">
                  <Button
                    className="w-full text-foreground"
                    disabled={!expenseSearchHasFilters(filters)}
                    onClick={clearFilters}
                    size="sm"
                    type="button"
                    variant="ghost"
                  >
                    {expenseSearchClearFiltersLabel}
                  </Button>
                </div>
              </PopoverContent>
            </Popover>
          )}

          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  aria-label="More actions"
                  className="h-11"
                  size="icon"
                  type="button"
                  variant="outline"
                />
              }
            >
              <MoreHorizontal />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {dateError ? (
                <DropdownMenuItem disabled>
                  <Download />
                  Export CSV
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem
                  render={
                    <a download href={csvExportHref(filters)} rel="noreferrer">
                      <Download />
                      Export CSV
                    </a>
                  }
                />
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      <p className="text-muted-foreground text-xs" id="expense-search-hint">
        {expenseSearchPeopleHint}{" "}
        <button
          className="font-medium text-primary underline underline-offset-2 hover:opacity-80"
          onClick={() => openFilters(true)}
          type="button"
        >
          {expenseSearchPeopleFilterLabel}
        </button>
      </p>
      {chips.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {chips.map((chip) => (
            <span
              className="inline-flex min-h-11 items-center gap-1 rounded-full bg-secondary py-0 pr-1 pl-2.5 text-secondary-foreground text-xs sm:min-h-7"
              key={chip.key}
            >
              {chip.label}
              <button
                aria-label={`Remove ${chip.label} filter`}
                className="flex size-9 items-center justify-center rounded-full hover:bg-background/60 sm:size-5"
                onClick={() =>
                  replaceFilters((current) =>
                    removeExpenseFilter(current, chip.key)
                  )
                }
                type="button"
              >
                <X className="size-3" />
              </button>
            </span>
          ))}
          <Button
            className="min-h-11 text-foreground sm:h-7"
            onClick={clearFilters}
            size="xs"
            type="button"
            variant="ghost"
          >
            {expenseSearchClearFiltersLabel}
          </Button>
        </div>
      ) : null}

      {dateError ? (
        !filtersOpen && (
          <p className="text-destructive text-sm" role="alert">
            {dateError}
          </p>
        )
      ) : (
        <div>
          <ExpenseList
            filtered={expenseSearchIsFiltered(filters)}
            filteredEmptyAction={
              <div className="flex flex-wrap justify-center gap-2">
                {emptyActions.clearSearch ? (
                  <Button
                    onClick={() => replaceFilters(clearExpenseSearchText)}
                    variant="outline"
                  >
                    {expenseSearchClearSearchLabel}
                  </Button>
                ) : null}
                {emptyActions.clearFilters ? (
                  <Button onClick={clearFilters} variant="outline">
                    {expenseSearchClearFiltersLabel}
                  </Button>
                ) : null}
              </div>
            }
            filters={listFilters}
            showGroup
          />
        </div>
      )}
    </div>
  )
}
