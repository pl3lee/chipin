import {
  expenseSearchEmptyDescription,
  expenseSearchEmptyTitle,
} from "@chipin/core/expense-search"
import type {
  Expense,
  GetV1ExpensesParams,
  ListExpensesResponseBody,
} from "@chipin/core/generated/model"
import {
  listState,
  nextPageFailureKey,
  nextPageState,
} from "@chipin/core/list-state"
import { LOAD_MORE_ERROR } from "@chipin/core/section-error"
import { hashKey, useInfiniteQuery } from "@tanstack/react-query"
import { Plus, ReceiptText, SearchX } from "lucide-react"
import {
  Component,
  createRef,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react"
import { useLocation } from "react-router"
import { EmptyState } from "~/components/empty-state"
import { ExpenseRow } from "~/components/expense-row"
import { SectionError } from "~/components/section-error"
import { Button } from "~/components/ui/button"
import { Skeleton } from "~/components/ui/skeleton"
import { useOptionalExpenseEditor } from "~/features/expense-editor/editor-context"
import { useMe } from "~/features/shell/use-me"
import { getGetV1ExpensesQueryKey, getV1Expenses } from "~/generated/api/client"
import { successData } from "~/lib/api-response"

export type ListExpensesParams = GetV1ExpensesParams

export type ExpenseListProps = {
  filters: ListExpensesParams
  canAdd?: boolean
  emptyAction?: ReactNode
  filteredEmptyAction?: ReactNode
  filtered?: boolean
  footer?: (hasMore: boolean) => ReactNode
  showGroup?: boolean
  singlePage?: boolean
}

const monthLabel = (month: string) => {
  const match = /^(\d{4})-(\d{2})$/.exec(month)
  if (!match) {
    return month
  }

  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
  }).format(new Date(Number(match[1]), Number(match[2]) - 1, 1))
}

const groupByMonth = (expenses: readonly Expense[]) => {
  const months: { month: string; expenses: Expense[] }[] = []
  for (const expense of expenses) {
    const month = expense.date.slice(0, 7)
    const current = months.at(-1)
    if (current && current.month === month) {
      current.expenses.push(expense)
    } else {
      months.push({ expenses: [expense], month })
    }
  }
  return months
}

const SKELETON_ROWS = ["one", "two", "three", "four", "five", "six"]

function ExpenseRowSkeleton() {
  return (
    <div className="flex items-center gap-3 px-2 py-2.5">
      <Skeleton className="size-8 rounded-[9px]" />
      <div className="flex-1 space-y-2">
        <Skeleton className="h-3 w-2/5" />
        <Skeleton className="h-2.5 w-1/3" />
      </div>
      <Skeleton className="h-3 w-16" />
    </div>
  )
}

type ExpenseGroupsProps = {
  children: ReactNode
  scope: string
  detailOpen: boolean
}

class ExpenseGroups extends Component<ExpenseGroupsProps> {
  private readonly listRef = createRef<HTMLDivElement>()

  getSnapshotBeforeUpdate(previous: ExpenseGroupsProps) {
    if (previous.scope !== this.props.scope || this.props.detailOpen) {
      return null
    }

    const list = this.listRef.current
    const active = list?.ownerDocument.activeElement
    return active instanceof HTMLAnchorElement &&
      list?.contains(active) &&
      active.closest("[data-pinned-expenses]")
      ? active
      : null
  }

  componentDidUpdate(
    _previous: ExpenseGroupsProps,
    _state: unknown,
    pinnedLink: HTMLAnchorElement | null
  ) {
    const list = this.listRef.current
    const document = list?.ownerDocument
    if (
      !pinnedLink ||
      pinnedLink.isConnected ||
      !document?.hasFocus() ||
      document.activeElement !== document.body
    ) {
      return
    }

    const href = pinnedLink.getAttribute("href")
    if (!href) {
      return
    }

    const relocatedLink = list?.querySelector<HTMLAnchorElement>(
      `[data-expense-month] a[href="${CSS.escape(href)}"]`
    )
    relocatedLink?.focus({ preventScroll: true })
    if (relocatedLink && document.activeElement === relocatedLink) {
      relocatedLink.scrollIntoView({
        behavior: "instant",
        block: "nearest",
        inline: "nearest",
      })
    }
  }

  render() {
    return (
      <div className="space-y-6" ref={this.listRef}>
        {this.props.children}
      </div>
    )
  }
}

export function ExpenseList({
  filters,
  canAdd = true,
  emptyAction,
  filtered = false,
  filteredEmptyAction,
  footer,
  showGroup = false,
  singlePage = false,
}: ExpenseListProps) {
  const editor = useOptionalExpenseEditor()
  const me = useMe()
  const location = useLocation()
  const params = new URLSearchParams(location.search)
  const detailOpen = params.has("expense") || params.has("conversion")
  const sentinelRef = useRef<HTMLDivElement | null>(null)
  const queryKey = [...getGetV1ExpensesQueryKey(filters), "infinite"]
  const query = useInfiniteQuery<
    ListExpensesResponseBody,
    Error,
    { pages: ListExpensesResponseBody[]; pageParams: string[] },
    readonly unknown[],
    string
  >({
    getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
    initialPageParam: "",
    queryFn: async ({ pageParam, signal }) => {
      const response = await getV1Expenses(
        {
          ...filters,
          cursor: pageParam === "" ? undefined : pageParam,
        },
        { signal }
      )
      const body = successData(response.data)
      if (!body) {
        throw new Error("Couldn't load expenses.")
      }
      return body
    },
    queryKey,
  })

  const expenses = (query.data?.pages ?? []).flatMap(
    (page) => page.expenses ?? []
  )
  const prioritized = Boolean(filters.prioritize_item_claims)
  const pendingClaims = prioritized
    ? expenses.filter((expense) => expense.needs_item_claim_confirmation)
    : []
  const months = groupByMonth(
    prioritized
      ? expenses.filter((expense) => !expense.needs_item_claim_confirmation)
      : expenses
  )
  const { fetchNextPage, hasNextPage, isFetchingNextPage } = query
  const state = listState({
    count: expenses.length,
    hasData: query.data !== undefined,
    isError: query.isError,
  })
  const nextCursor = query.data?.pages.at(-1)?.next_cursor ?? null
  const [failedCursor, setFailedCursor] = useState<string | null>(null)
  const latchKey = nextPageFailureKey(queryKey, nextCursor)
  const pagination = nextPageState({
    failedCursor,
    isFetchNextPageError: query.isFetchNextPageError,
    isFetchingNextPage,
    nextCursor,
    queryKey,
  })

  useEffect(() => {
    const errorUpdatedAt = query.errorUpdatedAt
    if (
      query.isFetchNextPageError &&
      latchKey &&
      nextCursor &&
      errorUpdatedAt > 0
    ) {
      setFailedCursor((prev) => (prev === latchKey ? prev : latchKey))
    }
  }, [query.isFetchNextPageError, query.errorUpdatedAt, latchKey, nextCursor])

  const nextPage = {
    failed: pagination.failed,
    fetching: pagination.fetching,
    retry: () => {
      setFailedCursor(null)
      void fetchNextPage()
    },
  }

  useEffect(() => {
    const node = sentinelRef.current
    if (
      singlePage ||
      !node ||
      !hasNextPage ||
      pagination.blocked ||
      query.isFetchNextPageError
    ) {
      return
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !isFetchingNextPage) {
          fetchNextPage()
        }
      },
      { rootMargin: "400px" }
    )

    observer.observe(node)
    return () => observer.disconnect()
  }, [
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    pagination.blocked,
    query.isFetchNextPageError,
    singlePage,
  ])

  if (state === "loading") {
    return (
      <div className="divide-y divide-border/70">
        {SKELETON_ROWS.map((row) => (
          <ExpenseRowSkeleton key={row} />
        ))}
      </div>
    )
  }

  if (state === "failed") {
    return (
      <SectionError
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
        section="expenses"
      />
    )
  }

  if (state === "empty" && filtered) {
    return (
      <EmptyState
        action={filteredEmptyAction}
        description={expenseSearchEmptyDescription}
        icon={SearchX}
        title={
          filters.kind === "conversion"
            ? "No matching conversions"
            : expenseSearchEmptyTitle
        }
      />
    )
  }

  if (state === "empty") {
    return (
      <EmptyState
        action={
          emptyAction ??
          (canAdd && editor ? (
            <Button
              onClick={() =>
                editor.open({
                  groupId: filters.group_id,
                  personIds: filters.person_id
                    ? [filters.person_id]
                    : undefined,
                })
              }
              size="sm"
            >
              <Plus />
              Add expense
            </Button>
          ) : undefined)
        }
        description={
          canAdd
            ? "Add the first one and ChipIn keeps the balances straight."
            : undefined
        }
        icon={ReceiptText}
        title="No expenses yet"
      />
    )
  }

  return (
    <ExpenseGroups
      detailOpen={detailOpen}
      scope={`${location.key}:${hashKey(queryKey)}`}
    >
      {pendingClaims.length > 0 ? (
        <section aria-label="Items to confirm" data-pinned-expenses>
          <h2 className="px-2 pb-1 font-medium text-[10px] text-muted-foreground uppercase tracking-[0.16em]">
            Items to confirm
          </h2>
          <div className="divide-y divide-border/70">
            {pendingClaims.map((expense) => (
              <ExpenseRow
                expense={expense}
                key={expense.id}
                meId={me.id}
                showGroup={showGroup}
              />
            ))}
          </div>
        </section>
      ) : null}
      {months.map((month) => (
        <section
          className="lg:[&_a]:scroll-my-2"
          data-expense-month
          key={month.month}
        >
          <h2 className="px-2 pb-1 font-medium text-[10px] text-muted-foreground uppercase tracking-[0.16em]">
            {monthLabel(month.month)}
          </h2>
          <div className="divide-y divide-border/70">
            {month.expenses.map((expense) => (
              <ExpenseRow
                expense={expense}
                key={expense.id}
                meId={me.id}
                showGroup={showGroup}
              />
            ))}
          </div>
        </section>
      ))}

      {isFetchingNextPage ? (
        <div className="divide-y divide-border/70">
          <ExpenseRowSkeleton />
          <ExpenseRowSkeleton />
        </div>
      ) : null}

      {nextPage.failed ? (
        <div className="px-4 py-6 text-center">
          <p className="text-muted-foreground text-sm">{LOAD_MORE_ERROR}</p>
          <Button
            className="mt-3"
            onClick={nextPage.retry}
            size="sm"
            variant="outline"
          >
            Retry
          </Button>
        </div>
      ) : null}

      {footer ? footer(hasNextPage) : null}

      <div aria-hidden className="h-px w-full" ref={sentinelRef} />
    </ExpenseGroups>
  )
}
