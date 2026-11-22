import Link from "next/link";
import { Search, SlidersHorizontal } from "lucide-react";
import type { CategoryDTO } from "@chipin/contracts";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/input";

export interface ExpenseFilterValues {
  q?: string;
  categoryId?: string;
  memberId?: string;
  from?: string;
  to?: string;
}

const control =
  "h-10 w-full rounded-xl border border-line-strong bg-card px-3 text-sm text-ink focus-visible:border-green focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green/20";

export function ExpenseFilters({
  action,
  categories,
  members,
  values,
  lockedGroupId,
}: {
  action: string;
  categories: CategoryDTO[];
  members?: { memberId: string; name: string }[];
  values: ExpenseFilterValues;
  lockedGroupId?: string;
}) {
  const resetHref = lockedGroupId ? action + "?tab=expenses" : action;
  const activeCount = [values.categoryId, values.memberId, values.from, values.to].filter(Boolean).length;
  return (
    <form
      method="get"
      action={action}
      className="mb-4 rounded-2xl border border-line bg-card/60 p-3 sm:p-4"
      aria-label="Filter expenses"
    >
      {lockedGroupId ? <input type="hidden" name="tab" value="expenses" /> : null}
      {/* CSS-only disclosure: collapsed on phones, always open from sm up. */}
      <input type="checkbox" id="expense-filters-toggle" className="peer sr-only" />
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <Label htmlFor="expense-filter-q">Search</Label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted" aria-hidden="true" />
            <input
              id="expense-filter-q"
              name="q"
              type="search"
              defaultValue={values.q ?? ""}
              placeholder="Description or notes"
              maxLength={200}
              className={control + " pl-9"}
            />
          </div>
        </div>
        <label
          htmlFor="expense-filters-toggle"
          className="inline-flex h-10 cursor-pointer select-none items-center gap-1.5 rounded-xl border border-line-strong bg-card px-3 text-[0.8125rem] font-medium text-ink-soft sm:hidden"
        >
          <SlidersHorizontal className="size-3.5" aria-hidden="true" />
          Filters
          {activeCount > 0 ? <span className="rounded-full bg-green px-1.5 text-[0.625rem] text-white">{activeCount}</span> : null}
        </label>
      </div>

      <div className="mt-2 hidden gap-2 peer-checked:grid sm:mt-3 sm:grid sm:grid-cols-2 lg:grid-cols-5">
        <div>
          <Label htmlFor="expense-filter-category">Category</Label>
          <select id="expense-filter-category" name="categoryId" defaultValue={values.categoryId ?? ""} className={control}>
            <option value="">All categories</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
        </div>
        {members && members.length > 0 ? (
          <div>
            <Label htmlFor="expense-filter-member">Person</Label>
            <select id="expense-filter-member" name="memberId" defaultValue={values.memberId ?? ""} className={control}>
              <option value="">Everyone</option>
              {members.map((member) => (
                <option key={member.memberId} value={member.memberId}>
                  {member.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <div>
          <Label htmlFor="expense-filter-from">From</Label>
          <input id="expense-filter-from" name="from" type="date" defaultValue={values.from ?? ""} className={control} />
        </div>
        <div>
          <Label htmlFor="expense-filter-to">To</Label>
          <input id="expense-filter-to" name="to" type="date" defaultValue={values.to ?? ""} className={control} />
        </div>
        <div className="flex items-end gap-2">
          <Button variant="ghost" size="sm" asChild>
            <Link href={resetHref}>Reset</Link>
          </Button>
          <Button type="submit" size="sm">
            Apply
          </Button>
        </div>
      </div>
      <p className="mt-2 hidden text-[0.6875rem] text-muted sm:block">Dates are inclusive. Totals follow the filters.</p>
    </form>
  );
}
