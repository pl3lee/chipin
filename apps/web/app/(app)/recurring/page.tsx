import { redirect } from "next/navigation";
import type { CategoryDTO, GroupDetailDTO, GroupSummaryDTO, RecurringDTO } from "@chipin/contracts";
import { Repeat } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { ProGate } from "@/components/insights/pro-gate";
import type { CategoryOption, GroupWithMembers } from "@/components/insights/types";
import { ApiRequestError, apiFetch, errorMessage } from "@/lib/api";
import { requireSession } from "@/lib/session";
import { RecurringList } from "./_components/recurring-list";

export const metadata = { title: "Recurring" };

export default async function RecurringPage() {
  const { user, entitlements } = await requireSession();
  const canUseRecurring = entitlements.limits.canUseRecurring;

  let schedules: RecurringDTO[] = [];
  let groups: GroupWithMembers[] = [];
  let categories: CategoryOption[] = [];
  let unavailable: string | null = null;
  let locked = !canUseRecurring;

  const [schedulesResult, groupsResult, categoriesResult] = await Promise.allSettled([
    canUseRecurring ? apiFetch<{ items: RecurringDTO[] }>("/recurring") : Promise.resolve({ items: [] as RecurringDTO[] }),
    apiFetch<GroupSummaryDTO[]>("/groups"),
    apiFetch<CategoryDTO[]>("/categories"),
  ]);

  if (schedulesResult.status === "fulfilled") {
    schedules = schedulesResult.value.items;
  } else {
    const reason = schedulesResult.reason;
    if (reason instanceof ApiRequestError && (reason.status === 401 || reason.code === "unauthorized")) redirect("/login");
    if (reason instanceof ApiRequestError && (reason.status === 402 || reason.code === "pro_required")) locked = true;
    else unavailable = errorMessage(reason);
  }

  if (categoriesResult.status === "fulfilled") {
    categories = categoriesResult.value.map((category) => ({
      id: category.id,
      name: category.name,
      icon: category.icon,
      color: category.color,
    }));
  }

  if (groupsResult.status === "fulfilled") {
    const summaries = groupsResult.value.filter((group) => !group.archivedAt);
    const details = await Promise.allSettled(summaries.map((group) => apiFetch<GroupDetailDTO>(`/groups/${group.id}`)));
    groups = summaries.map((group, index) => {
      const detail = details[index];
      const members = detail?.status === "fulfilled"
        ? detail.value.members
            .filter((member) => member.isActive)
            .map((member) => ({
              memberId: member.memberId,
              name: member.name,
              avatarColor: member.avatarColor,
              isMe: member.userId === user.id,
            }))
        : [];
      return { id: group.id, name: group.name, emoji: group.emoji, currency: group.currency, members };
    });
  }

  return (
    <div className="animate-rise">
      <PageHeader
        eyebrow="Set and forget"
        title="Recurring"
        subtitle="Scheduled expenses that post themselves — rent, subscriptions, the cleaner — with the split you picked once."
        actions={<Badge tone="amber">Pro</Badge>}
      />

      {locked ? (
        <ProGate
          title="Recurring expenses are part of Pro"
          description="Turn a template into a schedule: daily to yearly, with an interval and an end date. Pause it, resume it, or run it early whenever you need."
          perks={["Daily → yearly", "Pause + resume", "Run now", "End dates"]}
        />
      ) : unavailable ? (
        <EmptyState
          icon={<Repeat className="size-6" />}
          title="Recurring expenses aren't available yet"
          description={`GET /api/recurring answered with: ${unavailable}. This page is wired to the recurring contract and fills in when the ledger endpoints land.`}
        />
      ) : (
        <RecurringList schedules={schedules} groups={groups} categories={categories} canCreate={canUseRecurring} />
      )}
    </div>
  );
}
