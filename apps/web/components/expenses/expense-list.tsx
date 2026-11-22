import type { ExpenseSummaryDTO } from "@chipin/contracts";
import { monthKey } from "@/lib/format";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ExpenseRow } from "@/components/expenses/expense-row";
import { Receipt } from "lucide-react";

export interface ExpenseMonth {
  key: string;
  label: string;
  items: ExpenseSummaryDTO[];
}

export function groupExpensesByMonth(items: ExpenseSummaryDTO[]): ExpenseMonth[] {
  const months = new Map<string, ExpenseMonth>();
  for (const expense of items) {
    const key = monthKey(expense.spentAt);
    const existing = months.get(key);
    if (existing) {
      existing.items.push(expense);
    } else {
      const date = new Date(expense.spentAt);
      const label = Number.isNaN(date.getTime())
        ? key
        : new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" }).format(date);
      months.set(key, { key, label, items: [expense] });
    }
  }
  return Array.from(months.values());
}

export function ExpenseList({
  items,
  showGroup = false,
  showDate = true,
  emptyTitle = "No expenses yet",
  emptyDescription,
  emptyAction,
}: {
  items: ExpenseSummaryDTO[];
  showGroup?: boolean;
  showDate?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: React.ReactNode;
}) {
  if (items.length === 0) {
    return (
      <EmptyState
        icon={<Receipt className="size-6" />}
        title={emptyTitle}
        description={emptyDescription ?? "Add the first expense and balances appear here."}
        action={emptyAction}
      />
    );
  }
  const months = groupExpensesByMonth(items);
  return (
    <div className="space-y-5">
      {months.map((month) => (
        <section key={month.key} aria-label={month.label}>
          <div className="mb-2 flex items-center gap-3">
            <h3 className="text-[0.6875rem] font-semibold uppercase tracking-[0.14em] text-muted">{month.label}</h3>
            <span className="h-px flex-1 bg-line" aria-hidden="true" />
            <span className="numeric text-[0.6875rem] text-muted">{month.items.length}</span>
          </div>
          <Card className="divide-y divide-line overflow-hidden">
            {month.items.map((expense) => (
              <ExpenseRow key={expense.id} expense={expense} showGroup={showGroup} showDate={showDate} />
            ))}
          </Card>
        </section>
      ))}
    </div>
  );
}
