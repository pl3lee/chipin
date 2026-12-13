import type {
  Expense,
  GetV1ExpensesParams,
  ListExpensesResponseBody,
} from "@chipin/core/generated/model"
import { useInfiniteQuery } from "@tanstack/react-query"
import { Plus, ReceiptText, SearchX } from "lucide-react"
import { type ReactNode, useEffect, useRef } from "react"
import { EmptyState } from "~/components/empty-state"
import { ExpenseRow } from "~/components/expense-row"
import { Button } from "~/components/ui/button"
import { Skeleton } from "~/components/ui/skeleton"
import { useOptionalExpenseEditor } from "~/features/expense-editor/editor-context"
import { useExpenseHighlight } from "~/features/expense-editor/use-expense-highlight"
import { useMe } from "~/features/shell/use-me"
import { getGetV1ExpensesQueryKey, getV1Expenses } from "~/generated/api/client"
import { successData } from "~/lib/api-response"

export type ListExpensesParams = GetV1ExpensesParams

export type ExpenseListProps = {
  filters: ListExpensesParams
  emptyAction?: ReactNode
  filtered?: boolean
  showGroup?: boolean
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

export function ExpenseList({
  filters,
  emptyAction,
  filtered = false,
  showGroup = false,
}: ExpenseListProps) {
  const editor = useOptionalExpenseEditor()
  const highlight = useExpenseHighlight()
  const me = useMe()
  const sentinelRef = useRef<HTMLDivElement | null>(null)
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
    queryKey: [...getGetV1ExpensesQueryKey(filters), "infinite"],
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

  useEffect(() => {
    const node = sentinelRef.current
    if (!node || !hasNextPage) {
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
  }, [fetchNextPage, hasNextPage, isFetchingNextPage])

  if (query.isLoading) {
    return (
      <div className="divide-y divide-border/70">
        {SKELETON_ROWS.map((row) => (
          <ExpenseRowSkeleton key={row} />
        ))}
      </div>
    )
  }

  if (query.isError) {
    return (
      <div className="rounded-[10px] border border-border border-dashed bg-card/60 px-4 py-6 text-center">
        <p className="font-medium text-sm">Couldn't load expenses</p>
        <p className="mt-1 text-muted-foreground text-sm">
          {query.error.message}
        </p>
        <Button
          className="mt-3"
          onClick={() => query.refetch()}
          size="sm"
          variant="outline"
        >
          Try again
        </Button>
      </div>
    )
  }

  if (expenses.length === 0 && filtered) {
    return (
      <EmptyState
        description="Try another search or clear the filters."
        icon={SearchX}
        title="No matching expenses"
      />
    )
  }

  if (expenses.length === 0) {
    return (
      <EmptyState
        action={
          emptyAction ??
          (editor ? (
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
        description="Add the first one and ChipIn keeps the balances straight."
        icon={ReceiptText}
        title="No expenses yet"
      />
    )
  }

  return (
    <div className="space-y-6">
      {pendingClaims.length > 0 ? (
        <section aria-label="Items to confirm">
          <h2 className="px-2 pb-1 font-medium text-[10px] text-muted-foreground uppercase tracking-[0.16em]">
            Items to confirm
          </h2>
          <div className="divide-y divide-border/70">
            {pendingClaims.map((expense) => (
              <ExpenseRow
                expense={expense}
                highlightKind={
                  highlight?.expenseId === expense.id ? highlight.kind : null
                }
                key={expense.id}
                meId={me.id}
                showGroup={showGroup}
              />
            ))}
          </div>
        </section>
      ) : null}
      {months.map((month) => (
        <section key={month.month}>
          <h2 className="px-2 pb-1 font-medium text-[10px] text-muted-foreground uppercase tracking-[0.16em]">
            {monthLabel(month.month)}
          </h2>
          <div className="divide-y divide-border/70">
            {month.expenses.map((expense) => (
              <ExpenseRow
                expense={expense}
                highlightKind={
                  highlight?.expenseId === expense.id ? highlight.kind : null
                }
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

      <div aria-hidden className="h-px w-full" ref={sentinelRef} />
    </div>
  )
}
