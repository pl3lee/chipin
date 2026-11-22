import { redirect } from "next/navigation";
import type { BudgetDTO, CategoryDTO, GroupSummaryDTO } from "@chipin/contracts";
import { Target } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { LockedChart, ProGate } from "@/components/insights/pro-gate";
import { BudgetsView } from "./_components/budgets-view";
import type { CategoryOption, GroupOption } from "@/components/insights/types";
import { ApiRequestError, apiFetch, errorMessage } from "@/lib/api";
import { requireSession } from "@/lib/session";

export const metadata = { title: "Budgets" };

export default async function BudgetsPage() {
  const { user, entitlements } = await requireSession();
  const canUseBudgets = entitlements.limits.canUseBudgets;

  let budgets: BudgetDTO[] = [];
  let groups: GroupOption[] = [];
  let categories: CategoryOption[] = [];
  let unavailable: string | null = null;
  let locked = !canUseBudgets;

  const [groupsResult, categoriesResult, budgetsResult] = await Promise.allSettled([
    apiFetch<GroupSummaryDTO[]>("/groups"),
    apiFetch<CategoryDTO[]>("/categories"),
    canUseBudgets ? apiFetch<{ items: BudgetDTO[] }>("/budgets") : Promise.resolve({ items: [] as BudgetDTO[] }),
  ]);

  if (groupsResult.status === "fulfilled") {
    groups = groupsResult.value
      .filter((group) => !group.archivedAt)
      .map((group) => ({ id: group.id, name: group.name, emoji: group.emoji, currency: group.currency }));
  }
  if (categoriesResult.status === "fulfilled") {
    categories = categoriesResult.value.map((category) => ({
      id: category.id,
      name: category.name,
      icon: category.icon,
      color: category.color,
    }));
  }
  if (budgetsResult.status === "fulfilled") {
    budgets = budgetsResult.value.items;
  } else {
    const reason = budgetsResult.reason;
    if (reason instanceof ApiRequestError && (reason.status === 401 || reason.code === "unauthorized")) redirect("/login");
    if (reason instanceof ApiRequestError && (reason.status === 402 || reason.code === "pro_required")) locked = true;
    else unavailable = errorMessage(reason);
  }

  return (
    <div className="animate-rise">
      <PageHeader
        eyebrow="Pro planning"
        title="Budgets"
        subtitle="Set a number for a category, a group or everything you spend, then watch the pace instead of the total."
        actions={<Badge tone="amber">Pro</Badge>}
      />

      {locked ? (
        <div className="space-y-4">
          <ProGate
            title="Budgets are part of Pro"
            description="Set limits for categories, groups or your whole ledger. ChipIn tracks what's spent, what's left, and whether you're ahead of the month."
            perks={["Weekly, monthly or yearly", "Per category or group", "Pace tracking", "Over-budget warnings"]}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <LockedChart label="Category budget" className="h-[120px]" />
            <LockedChart label="Group budget" className="h-[120px]" />
          </div>
        </div>
      ) : unavailable ? (
        <EmptyState
          icon={<Target className="size-6" />}
          title="Budgets aren't available yet"
          description={`GET /api/budgets answered with: ${unavailable}. This page is wired to the budget contract and fills in when the ledger endpoints land.`}
        />
      ) : (
        <BudgetsView budgets={budgets} groups={groups} categories={categories} currency={user.defaultCurrency} />
      )}
    </div>
  );
}
