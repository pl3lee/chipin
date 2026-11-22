import Link from "next/link";
import { Plus } from "lucide-react";
import { requireSession } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { first, getCategories, getExpenses, startOfDayIso, endOfDayIso, getGroups } from "@/components/ledger/data";
import { ExpenseFilters } from "@/components/expenses/expense-filters";
import { ExpenseList } from "@/components/expenses/expense-list";

export const metadata = { title: "Expenses" };

function buildHref(filters: Record<string, string | undefined>, cursor?: string): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value) search.set(key, value);
  }
  if (cursor) search.set("cursor", cursor);
  const query = search.toString();
  return query ? "/expenses?" + query : "/expenses";
}

export default async function ExpensesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireSession();
  const query = await searchParams;
  const q = first(query.q)?.trim();
  const categoryId = first(query.categoryId);
  const memberId = first(query.memberId);
  const from = first(query.from);
  const to = first(query.to);
  const cursor = first(query.cursor);

  const [page, categories, groups] = await Promise.all([
    getExpenses({
      scope: "all",
      q: q || undefined,
      categoryId: categoryId || undefined,
      memberId: memberId || undefined,
      from: startOfDayIso(from),
      to: endOfDayIso(to),
      cursor,
      limit: 30,
    }),
    getCategories(),
    getGroups(),
  ]);

  const filters = { q, categoryId, memberId, from, to };
  const active = Boolean(q || categoryId || memberId || from || to);
  const hasGroups = groups.some((group) => !group.archivedAt);

  return (
    <div className="animate-rise mx-auto max-w-4xl">
      <PageHeader
        eyebrow="Ledger"
        title="All expenses"
        subtitle="Every expense you can see, across every group."
        actions={
          <Button asChild>
            <Link href="/expenses/new">
              <Plus className="size-4" /> Add expense
            </Link>
          </Button>
        }
      />

      {!hasGroups ? (
        <EmptyState
          title="No expenses without a ledger"
          description="Create a group, then add your first expense."
          action={
            <Button asChild>
              <Link href="/groups">Go to groups</Link>
            </Button>
          }
        />
      ) : (
        <>
          <ExpenseFilters action="/expenses" categories={categories} values={filters} />
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[0.75rem] text-muted">
              {page.items.length === 0
                ? active
                  ? "No expenses match these filters."
                  : "No expenses yet."
                : page.items.length + (active ? " matching expenses" : " expenses") + (cursor ? " on this page" : "")}
            </p>
            <div className="flex items-center gap-2">
              {cursor ? (
                <Button variant="ghost" size="sm" asChild>
                  <Link href={buildHref(filters)}>Back to latest</Link>
                </Button>
              ) : null}
              {page.nextCursor ? (
                <Button variant="secondary" size="sm" asChild>
                  <Link href={buildHref(filters, page.nextCursor)}>Older expenses</Link>
                </Button>
              ) : null}
            </div>
          </div>

          <ExpenseList
            items={page.items}
            showGroup
            emptyTitle={active ? "Nothing matches those filters" : "No expenses yet"}
            emptyDescription={
              active ? "Try a wider date range or clear the search." : "Add the first one — a coffee, a cab, rent — and it shows up here."
            }
            emptyAction={
              <Button asChild variant={active ? "secondary" : "primary"}>
                <Link href={active ? "/expenses" : "/expenses/new"}>{active ? "Clear filters" : "Add an expense"}</Link>
              </Button>
            }
          />
        </>
      )}
    </div>
  );
}
