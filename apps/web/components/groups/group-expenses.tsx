import Link from "next/link";
import { Plus } from "lucide-react";
import type { GroupDetailDTO } from "@chipin/contracts";
import { first, getCategories, getExpenses, startOfDayIso, endOfDayIso } from "@/components/ledger/data";
import { Button } from "@/components/ui/button";
import { ExpenseFilters } from "@/components/expenses/expense-filters";
import { ExpenseList } from "@/components/expenses/expense-list";

type Params = Record<string, string | string[] | undefined>;

function buildHref(groupId: string, filters: Record<string, string | undefined>, cursor?: string): string {
  const search = new URLSearchParams();
  search.set("tab", "expenses");
  for (const [key, value] of Object.entries(filters)) {
    if (value) search.set(key, value);
  }
  if (cursor) search.set("cursor", cursor);
  return "/groups/" + groupId + "?" + search.toString();
}

export async function GroupExpenses({ group, searchParams }: { group: GroupDetailDTO; searchParams: Params }) {
  const q = first(searchParams.q)?.trim();
  const categoryId = first(searchParams.categoryId);
  const memberId = first(searchParams.memberId);
  const from = first(searchParams.from);
  const to = first(searchParams.to);
  const cursor = first(searchParams.cursor);

  const [page, categories] = await Promise.all([
    getExpenses({
      groupId: group.id,
      q: q || undefined,
      categoryId: categoryId || undefined,
      memberId: memberId || undefined,
      from: startOfDayIso(from),
      to: endOfDayIso(to),
      cursor,
      limit: 25,
    }),
    getCategories(),
  ]);

  const filters = { q, categoryId, memberId, from, to };
  const active = Boolean(q || categoryId || memberId || from || to);
  const addHref = "/expenses/new?groupId=" + group.id;

  return (
    <div>
      <ExpenseFilters
        action={"/groups/" + group.id}
        categories={categories}
        members={group.members.map((member) => ({ memberId: member.memberId, name: member.name }))}
        values={filters}
        lockedGroupId={group.id}
      />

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
              <Link href={buildHref(group.id, filters)}>Back to latest</Link>
            </Button>
          ) : null}
          {page.nextCursor ? (
            <Button variant="secondary" size="sm" asChild>
              <Link href={buildHref(group.id, filters, page.nextCursor)}>Older expenses</Link>
            </Button>
          ) : null}
        </div>
      </div>

      <ExpenseList
        items={page.items}
        emptyTitle={active ? "Nothing matches those filters" : "No expenses in this group yet"}
        emptyDescription={
          active
            ? "Try a wider date range, another category, or clear the search."
            : "Add the first expense — ChipIn works out who owes whom from there."
        }
        emptyAction={
          <Button asChild variant={active ? "secondary" : "primary"}>
            <Link href={active ? "/groups/" + group.id + "?tab=expenses" : addHref}>
              {active ? "Clear filters" : "Add the first expense"}
            </Link>
          </Button>
        }
      />

      {page.items.length > 0 ? (
        <div className="mt-4 flex justify-center">
          <Button asChild variant="ghost" size="sm">
            <Link href={addHref}>
              <Plus className="size-3.5" /> Add expense to {group.name}
            </Link>
          </Button>
        </div>
      ) : null}
    </div>
  );
}
