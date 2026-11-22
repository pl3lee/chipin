import { Avatar } from "@/components/ui/avatar";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { BalanceAmount, Money, ProGate, StatCard } from "@/components/ledger/bits";
import { getInsights } from "@/components/ledger/data";
import type { GroupDetailDTO } from "@chipin/contracts";

export async function GroupTotals({ group, isPro }: { group: GroupDetailDTO; isPro: boolean }) {
  const totals = group.totals;
  const average = totals.expenseCount > 0 ? Math.round(totals.totalMinor / totals.expenseCount) : 0;
  const insights = isPro ? await getInsights(group.id + ":" + group.currency, { groupId: group.id, currency: group.currency }) : null;
  const perMember = insights?.byMember ?? [];
  const maxMember = Math.max(1, ...perMember.map((member) => member.amountMinor));

  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Expenses" value={totals.expenseCount} hint={"in " + group.name} />
        <StatCard label="Total spent" value={<Money amountMinor={totals.totalMinor} currency={totals.currency} />} hint={"All time, " + totals.currency} />
        <StatCard label="This month" value={<Money amountMinor={totals.thisMonthMinor} currency={totals.currency} />} hint="Calendar month to date" />
        <StatCard label="Average expense" value={<Money amountMinor={average} currency={totals.currency} />} hint={totals.expenseCount > 0 ? "Across " + totals.expenseCount + " expenses" : "No expenses yet"} />
      </div>

      {!isPro ? (
        <ProGate
          title="Per-person totals are a Pro view"
          description="See what each member has spent over the group’s lifetime, and how this month compares to the last."
          features={["Per-member spending totals", "Month-over-month deltas", "Charts across every group"]}
        />
      ) : (
        <Card className="p-5">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="font-display text-xl leading-tight">Spent per person</h2>
              <p className="mt-0.5 text-[0.8125rem] text-muted">Their share of every expense in this group.</p>
            </div>
            {typeof insights?.deltaPct === "number" ? (
              <p className="text-[0.75rem] text-muted">
                This period is{" "}
                <span className={insights.deltaPct > 0 ? "font-semibold text-coral" : "font-semibold text-green-deep"}>
                  {Math.abs(insights.deltaPct).toFixed(0)}% {insights.deltaPct > 0 ? "higher" : "lower"}
                </span>{" "}
                than the previous one.
              </p>
            ) : null}
          </div>

          {perMember.length === 0 ? (
            <p className="mt-4 rounded-xl border border-dashed border-line-strong/80 px-4 py-6 text-center text-[0.8125rem] text-muted">
              No per-person totals yet. Add an expense to see the breakdown.
            </p>
          ) : (
            <ul className="mt-4 space-y-3">
              {perMember.map((member) => (
                <li key={member.memberId} className="flex flex-wrap items-center gap-3">
                  <Avatar name={member.name} color={member.avatarColor} size={26} />
                  <span className="w-28 min-w-0 truncate text-[0.8125rem] sm:w-36">{member.name}</span>
                  <Progress value={(member.amountMinor / maxMember) * 100} className="min-w-24 flex-1" />
                  <Money amountMinor={member.amountMinor} currency={totals.currency} className="text-[0.8125rem] font-medium" />
                </li>
              ))}
            </ul>
          )}

          <p className="mt-4 border-t border-line pt-3 text-[0.6875rem] text-muted">
            Net positions for this group:
            <span className="ml-2 inline-flex flex-wrap gap-x-3 gap-y-1">
              {group.balances.map((balance) => {
                const member = group.members.find((entry) => entry.memberId === balance.memberId);
                return (
                  <span key={balance.memberId} className="inline-flex items-center gap-1">
                    {member?.name.split(" ")[0] ?? "Member"}
                    <BalanceAmount amountMinor={balance.amountMinor} currency={balance.currency} className="font-medium" />
                  </span>
                );
              })}
            </span>
          </p>
        </Card>
      )}

      <p className="text-[0.6875rem] text-muted">
        Amounts are converted into {group.currency} at the rate recorded on each expense.
      </p>
    </div>
  );
}
