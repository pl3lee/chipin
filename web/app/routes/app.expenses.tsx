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
  Plus,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react"
import { useMemo, useRef, useState, useSyncExternalStore } from "react"
import { useLocation, useNavigationType, useSearchParams } from "react-router"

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
  SheetTrigger,
} from "~/components/ui/sheet"
import { useExpenseEditor } from "~/features/expense-editor/editor-context"
import {
  activeExpenseFilterChips,
  csvExportHref,
  type ExpenseFilterKey,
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
type DateRange = Pick<ExpenseSearchFilters, "dateFrom" | "dateTo">
type ExpenseDateDraft = {
  dates: DateRange
  locationKey: string
  nextUrlDates?: string
  urlDates: string
}

const dateErrorId = "expense-search-date-error"

function FilterFields({
  categories,
  dateError,
  filters,
  friends,
  groups,
  me,
  personSelectRef,
  toDateRef,
  updateDates,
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
  toDateRef: React.RefObject<HTMLInputElement | null>
  updateDates: (patch: Partial<DateRange>) => void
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
            onChange={(event) => updateDates({ dateFrom: event.target.value })}
            type="date"
            value={filters.dateFrom}
          />
        </label>
        <label className="block space-y-1">
          <span className={filterLabelClassName}>To</span>
          <input
            aria-describedby={dateError ? dateErrorId : undefined}
            aria-invalid={Boolean(dateError)}
            aria-label="To date"
            className={nativeControlClassName}
            onChange={(event) => updateDates({ dateTo: event.target.value })}
            ref={toDateRef}
            type="date"
            value={filters.dateTo}
          />
        </label>
      </div>
      {dateError ? (
        <p className="text-destructive text-sm" id={dateErrorId} role="alert">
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
  const { openExpenseEditor } = useExpenseEditor()
  const location = useLocation()
  const navigationType = useNavigationType()
  const [searchParams, setSearchParams] = useSearchParams()
  const filters = useMemo(
    () => parseExpensesSearch(searchParams),
    [searchParams]
  )
  const pendingFiltersRef = useRef<{
    filters: ExpenseSearchFilters
    locationKey: string
  } | null>(null)
  const [dateDraft, setDateDraft] = useState<ExpenseDateDraft | null>(null)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [filterShortcut, setFilterShortcut] = useState<
    "person" | "dates" | null
  >(null)
  const personSelectRef = useRef<HTMLSelectElement | null>(null)
  const toDateRef = useRef<HTMLInputElement | null>(null)
  const datesShortcutRef = useRef<HTMLButtonElement | null>(null)
  const peopleShortcutRef = useRef<HTMLButtonElement | null>(null)
  const filtersTriggerRef = useRef<HTMLButtonElement | null>(null)
  const isPhone = useIsPhone()
  const urlDates = `${filters.dateFrom}/${filters.dateTo}`
  const [seenNavigation, setSeenNavigation] = useState({
    key: location.key,
    navigationType,
  })
  if (
    seenNavigation.key !== location.key ||
    seenNavigation.navigationType !== navigationType
  ) {
    setSeenNavigation({ key: location.key, navigationType })
    if (navigationType === "POP") {
      setDateDraft((draft) =>
        draft?.locationKey === location.key ? draft : null
      )
    }
  }

  const openFilters = (shortcut: "person" | "dates") => {
    setFilterShortcut(shortcut)
    setFiltersOpen(true)
  }
  const initialFocus =
    filterShortcut === "person"
      ? personSelectRef
      : filterShortcut === "dates"
        ? toDateRef
        : undefined
  const finalFocus = () =>
    (filterShortcut === "person" && peopleShortcutRef.current) ||
    (filterShortcut === "dates" && datesShortcutRef.current) ||
    filtersTriggerRef.current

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
  const urlDateError = expenseSearchDateError(filters)
  const chips = activeExpenseFilterChips(filters, names).filter(
    (chip) => !urlDateError || chip.key !== "dateRange"
  )
  const draftMatchesUrl =
    dateDraft !== null &&
    (dateDraft.urlDates === urlDates || dateDraft.nextUrlDates === urlDates)
  const filterFields = draftMatchesUrl
    ? { ...filters, ...dateDraft?.dates }
    : filters
  const dateError = expenseSearchDateError(filterFields)

  const activeFilters = () => {
    const pending = pendingFiltersRef.current
    return pending?.locationKey === location.key ? pending.filters : filters
  }

  const replaceFilters = (
    change: (current: ExpenseSearchFilters) => ExpenseSearchFilters
  ) => {
    const next = change(activeFilters())
    pendingFiltersRef.current = { filters: next, locationKey: location.key }
    setSearchParams(expensesSearchParams(next, searchParams), {
      preventScrollReset: true,
      replace: true,
    })
  }

  const update = (patch: Partial<ExpenseSearchFilters>) =>
    replaceFilters((current) => ({ ...current, ...patch }))

  const updateDates = (patch: Partial<DateRange>) => {
    const current = activeFilters()
    const dates: DateRange = {
      dateFrom: current.dateFrom,
      dateTo: current.dateTo,
      ...(draftMatchesUrl ? dateDraft?.dates : null),
      ...patch,
    }
    if (expenseSearchDateError(dates)) {
      const nextUrlDates = `${current.dateFrom}/${current.dateTo}`
      setDateDraft({
        dates,
        locationKey: location.key,
        urlDates,
        ...(nextUrlDates === urlDates ? null : { nextUrlDates }),
      })
      toDateRef.current?.focus()
      return
    }
    setDateDraft(null)
    replaceFilters((current) => ({ ...current, ...dates }))
  }

  const clearFilters = () => {
    setDateDraft(null)
    replaceFilters(clearExpenseSearchFilters)
  }
  const removeFilter = (key: ExpenseFilterKey) => {
    if (key === "dateRange") {
      setDateDraft(null)
    }
    replaceFilters((current) => removeExpenseFilter(current, key))
  }
  const emptyActions = expenseSearchEmptyActions(filters)

  return (
    <div className="space-y-4 pt-6">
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

        <fieldset
          aria-label="Search actions"
          className="flex min-w-0 flex-wrap items-center gap-2"
        >
          {isPhone ? (
            <Sheet
              onOpenChange={(open) => {
                if (open) setFilterShortcut(null)
                setFiltersOpen(open)
              }}
              open={filtersOpen}
            >
              <SheetTrigger
                render={
                  <Button
                    className="h-auto min-h-[44px] gap-[6px] px-[10px] [&_svg]:size-[16px]"
                    ref={filtersTriggerRef}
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
              </SheetTrigger>
              <SheetContent
                className="max-h-[85svh]"
                finalFocus={finalFocus}
                initialFocus={initialFocus}
                side="bottom"
              >
                <SheetHeader className="shrink-0">
                  <SheetTitle>Filters</SheetTitle>
                </SheetHeader>
                <SheetBody className="px-6">
                  <FilterFields
                    categories={categories}
                    dateError={dateError}
                    filters={filterFields}
                    friends={friends}
                    groups={groups}
                    me={me}
                    personSelectRef={personSelectRef}
                    toDateRef={toDateRef}
                    updateDates={updateDates}
                    stacked
                    update={update}
                  />
                </SheetBody>
                <SheetFooter className="flex-row flex-wrap gap-2 border-border border-t px-6">
                  <Button
                    className="flex-1 text-foreground"
                    disabled={!expenseSearchHasFilters(filterFields)}
                    onClick={clearFilters}
                    type="button"
                    variant="ghost"
                  >
                    {expenseSearchClearFiltersLabel}
                  </Button>
                  <Button
                    className="flex-1"
                    onClick={() => {
                      if (dateError) {
                        toDateRef.current?.focus()
                      } else {
                        setFiltersOpen(false)
                      }
                    }}
                    type="button"
                  >
                    Show results
                  </Button>
                </SheetFooter>
              </SheetContent>
            </Sheet>
          ) : (
            <Popover
              onOpenChange={(open) => {
                if (open) setFilterShortcut(null)
                setFiltersOpen(open)
              }}
              open={filtersOpen}
            >
              <PopoverTrigger
                render={
                  <Button
                    className="h-11"
                    ref={filtersTriggerRef}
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
                className="max-h-(--available-height) w-80 max-w-(--available-width) overflow-y-auto"
                finalFocus={filterShortcut ? finalFocus : undefined}
                initialFocus={initialFocus}
              >
                <FilterFields
                  categories={categories}
                  dateError={dateError}
                  filters={filterFields}
                  friends={friends}
                  groups={groups}
                  me={me}
                  personSelectRef={personSelectRef}
                  toDateRef={toDateRef}
                  updateDates={updateDates}
                  stacked={false}
                  update={update}
                />
                <div className="mt-2 border-border border-t pt-2">
                  <Button
                    className="w-full text-foreground"
                    disabled={!expenseSearchHasFilters(filterFields)}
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

          <Button
            className="h-auto min-h-[44px] gap-[6px] px-[10px] lg:hidden [&_svg]:size-[16px]"
            onClick={() => openExpenseEditor()}
            type="button"
          >
            <Plus />
            Add expense
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  aria-label="More actions"
                  className="size-[44px] min-h-0 min-w-0"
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
        </fieldset>
      </div>
      <p className="text-muted-foreground text-xs" id="expense-search-hint">
        {expenseSearchPeopleHint}{" "}
        <button
          className="font-medium text-primary underline underline-offset-2 hover:opacity-80"
          onClick={() => openFilters("person")}
          ref={peopleShortcutRef}
          type="button"
        >
          {expenseSearchPeopleFilterLabel}
        </button>
      </p>
      {chips.length > 0 || urlDateError ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {chips.map((chip) => (
            <span
              className="inline-flex min-h-11 max-w-full items-center gap-1 rounded-full bg-secondary py-0 pr-1 pl-2.5 text-secondary-foreground text-xs"
              key={chip.key}
            >
              <span className="wrap-anywhere min-w-0">{chip.label}</span>
              <button
                aria-label={`Remove ${chip.label} filter`}
                className="flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-background/60"
                onClick={() => removeFilter(chip.key)}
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

      {dateError && !filtersOpen ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-destructive text-sm" role="alert">
            {dateError}
          </p>
          <Button
            onClick={() => openFilters("dates")}
            ref={datesShortcutRef}
            size="sm"
            type="button"
            variant="outline"
          >
            Edit dates
          </Button>
        </div>
      ) : null}

      {!urlDateError ? (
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
            emptyAction={
              <Button
                className="hidden lg:inline-flex"
                onClick={() => openExpenseEditor()}
                size="sm"
              >
                <Plus />
                Add expense
              </Button>
            }
            filters={listFilters}
            showGroup
          />
        </div>
      ) : null}
    </div>
  )
}
