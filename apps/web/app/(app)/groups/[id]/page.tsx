import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireSession } from "@/lib/session";
import { getGroup } from "@/components/ledger/data";
import { GroupHeader } from "@/components/groups/group-header";
import { GroupTabs, parseGroupTab } from "@/components/groups/group-tabs";
import { GroupExpenses } from "@/components/groups/group-expenses";
import { GroupBalances } from "@/components/groups/group-balances";
import { GroupTotals } from "@/components/groups/group-totals";
import { GroupSettings } from "@/components/groups/group-settings";
import { DetailSkeleton, ListSkeleton } from "@/components/ledger/skeletons";

type SearchParams = Record<string, string | string[] | undefined>;

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const group = await getGroup(id);
  return { title: group?.name ?? "Group" };
}

export default async function GroupPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const session = await requireSession();
  const { id } = await params;
  const query = await searchParams;
  const group = await getGroup(id);
  if (!group) notFound();

  const tab = parseGroupTab(query.tab);
  const myMember = group.members.find((member) => member.userId === session.user.id);
  const myBalance =
    group.balances.find((balance) => balance.memberId === myMember?.memberId)?.amountMinor ?? myMember?.balanceMinor ?? 0;

  return (
    <div className="animate-rise">
      <GroupHeader group={group} myBalanceMinor={myBalance} />
      <GroupTabs groupId={group.id} active={tab} expenseCount={group.totals.expenseCount} />

      {tab === "expenses" ? (
        <Suspense key={JSON.stringify(query)} fallback={<ListSkeleton rows={6} />}>
          <GroupExpenses group={group} searchParams={query} />
        </Suspense>
      ) : null}

      {tab === "balances" ? (
        <Suspense fallback={<DetailSkeleton />}>
          <GroupBalances group={group} currentUserId={session.user.id} />
        </Suspense>
      ) : null}

      {tab === "totals" ? (
        <Suspense fallback={<DetailSkeleton />}>
          <GroupTotals group={group} isPro={session.entitlements.limits.canUseCharts} />
        </Suspense>
      ) : null}

      {tab === "settings" ? (
        <GroupSettings group={group} currentUserId={session.user.id} isPro={session.entitlements.limits.canUseCharts} />
      ) : null}
    </div>
  );
}
