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
import {
  Download,
  MoreHorizontal,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"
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
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "~/components/ui/popover"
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

const selectClassName =
  "h-9 w-full rounded-md border border-input bg-card px-2 text-sm"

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

export default function AllExpensesRoute() {
  const [searchParams, setSearchParams] = useSearchParams()
  const filters = useMemo(
    () => parseExpensesSearch(searchParams),
    [searchParams]
  )
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [focusPersonFilter, setFocusPersonFilter] = useState(false)
  const personSelectRef = useRef<HTMLSelectElement | null>(null)

  useEffect(() => {
    if (filtersOpen && focusPersonFilter) {
      personSelectRef.current?.focus()
      setFocusPersonFilter(false)
    }
  }, [filtersOpen, focusPersonFilter])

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

  const update = (patch: Partial<ExpenseSearchFilters>) => {
    setSearchParams(expensesSearchParams({ ...filters, ...patch }), {
      preventScrollReset: true,
      replace: true,
    })
  }

  const clearFilters = () => update(clearExpenseSearchFilters(filters))
  const emptyActions = expenseSearchEmptyActions(filters)

  return (
    <div className="space-y-4 pt-6 pb-16 lg:pb-0">
      <h1 className="font-heading font-semibold text-3xl tracking-tight">
        All expenses
      </h1>

      <div className="flex items-center gap-2">
        <div className="relative flex-1">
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

        <Popover onOpenChange={setFiltersOpen} open={filtersOpen}>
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
          <PopoverContent align="end" className="w-80">
            <div className="space-y-2">
              <label className="block space-y-1">
                <span className={filterLabelClassName}>Group</span>
                <select
                  className={selectClassName}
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
                  className={selectClassName}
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

              <div className="grid grid-cols-2 gap-2">
                <label className="block space-y-1">
                  <span className={filterLabelClassName}>Category</span>
                  <select
                    className={selectClassName}
                    onChange={(event) =>
                      update({ category: event.target.value })
                    }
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
                    className={selectClassName}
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

              <div className="grid grid-cols-2 gap-2">
                <label className="block space-y-1">
                  <span className={filterLabelClassName}>From</span>
                  <input
                    aria-label="From date"
                    className={selectClassName}
                    onChange={(event) =>
                      update({ dateFrom: event.target.value })
                    }
                    type="date"
                    value={filters.dateFrom}
                  />
                </label>
                <label className="block space-y-1">
                  <span className={filterLabelClassName}>To</span>
                  <input
                    aria-label="To date"
                    className={selectClassName}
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

              <span className="flex items-center gap-2 pt-1 text-sm">
                <Checkbox
                  aria-label="Include deleted"
                  checked={filters.includeDeleted}
                  onCheckedChange={(checked) =>
                    update({ includeDeleted: checked === true })
                  }
                />
                Include deleted
              </span>
              <Button
                disabled={!expenseSearchHasFilters(filters)}
                onClick={clearFilters}
                type="button"
                variant="ghost"
              >
                {expenseSearchClearFiltersLabel}
              </Button>
            </div>
          </PopoverContent>
        </Popover>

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
      <p className="text-muted-foreground text-xs" id="expense-search-hint">
        {expenseSearchPeopleHint}{" "}
        <button
          className="font-medium text-primary underline underline-offset-2 hover:opacity-80"
          onClick={() => {
            setFocusPersonFilter(true)
            setFiltersOpen(true)
          }}
          type="button"
        >
          {expenseSearchPeopleFilterLabel}
        </button>
      </p>

      {chips.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {chips.map((chip) => (
            <span
              className="inline-flex h-7 items-center gap-1 rounded-full bg-secondary py-0 pr-1 pl-2.5 text-secondary-foreground text-xs"
              key={chip.key}
            >
              {chip.label}
              <button
                aria-label={`Remove ${chip.label} filter`}
                className="flex size-5 items-center justify-center rounded-full hover:bg-background/60"
                onClick={() => update(removeExpenseFilter(filters, chip.key))}
                type="button"
              >
                <X className="size-3" />
              </button>
            </span>
          ))}
          <Button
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
        <ExpenseList
          filtered={expenseSearchIsFiltered(filters)}
          filteredEmptyAction={
            <div className="flex flex-wrap justify-center gap-2">
              {emptyActions.clearSearch ? (
                <Button
                  onClick={() => update(clearExpenseSearchText(filters))}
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
      )}
    </div>
  )
}
