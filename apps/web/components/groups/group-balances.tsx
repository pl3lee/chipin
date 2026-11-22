import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { BalanceAmount } from "@/components/ledger/bits";
import { SettleUpDialog } from "@/components/ledger/settle-up-dialog";
import { getBalances } from "@/components/ledger/data";
import { groupBalanceRows, groupTransfers } from "@/components/ledger/types";
import type { GroupDetailDTO } from "@chipin/contracts";
import { money } from "@/lib/format";
import { cn } from "@/lib/utils";
import { HandCoins } from "lucide-react";

export async function GroupBalances({ group, currentUserId }: { group: GroupDetailDTO; currentUserId: string }) {
  const live = await getBalances(group.id, group.currency);
  const rows = groupBalanceRows(group, live);
  const transfers = groupTransfers(group, live);
  const people = group.members.map((member) => ({ memberId: member.memberId, name: member.name, avatarColor: member.avatarColor }));
  const byMember = new Map(rows.map((row) => [row.member.memberId, row]));
  const me = rows.find((row) => row.member.userId === currentUserId);
  const maxAbs = Math.max(1, ...rows.map((row) => Math.abs(row.amountMinor)));

  return (
    <div className="grid gap-5 lg:grid-cols-[1.05fr_1fr]">
      <Card className="p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-xl leading-tight">Your position</h2>
            <p className="mt-0.5 text-[0.8125rem] text-muted">
              {me ? (me.amountMinor === 0 ? "You are all square in this group." : me.amountMinor > 0 ? "The group owes you." : "You owe the group.") : "You are not a member of this group."}
            </p>
          </div>
          <HandCoins className="size-5 text-muted" aria-hidden="true" />
        </div>
        <p className="mt-4">
          <BalanceAmount amountMinor={me?.amountMinor ?? 0} currency={group.currency} className="font-display text-4xl leading-none" />
        </p>
        <div className="mt-5 border-t border-line pt-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[0.6875rem] font-semibold uppercase tracking-[0.14em] text-muted">Net per person</h3>
            <p className="flex items-center gap-3 text-[0.625rem] text-muted">
              <span className="flex items-center gap-1"><span className="h-1.5 w-3 rounded-full bg-coral" aria-hidden="true" /> owes</span>
              <span className="flex items-center gap-1"><span className="h-1.5 w-3 rounded-full bg-green" aria-hidden="true" /> is owed</span>
            </p>
          </div>
          <ul className="mt-2 divide-y divide-line">
            {rows.map((row) => {
              const width = Math.min(50, (Math.abs(row.amountMinor) / maxAbs) * 50);
              return (
                <li key={row.member.memberId} className="py-2.5">
                  <div className="flex items-center gap-2">
                    <Avatar name={row.member.name} color={row.member.avatarColor} src={row.member.avatarUrl} size={24} />
                    <span className="min-w-0 flex-1 truncate text-[0.8125rem]">
                      {row.member.name}
                      {row.member.userId === currentUserId ? <span className="ml-1.5 text-[0.6875rem] text-muted">you</span> : null}
                    </span>
                    <BalanceAmount amountMinor={row.amountMinor} currency={group.currency} className="text-[0.8125rem] font-medium" />
                  </div>
                  <div className="mt-1.5 flex h-1.5 items-center rounded-full bg-paper-deep" aria-hidden="true">
                    <div className="flex h-full w-1/2 justify-end">
                      {row.amountMinor < 0 ? <span className="h-full rounded-l-full bg-coral" style={{ width: width * 2 + "%" }} /> : null}
                    </div>
                    <span className="h-full w-px bg-line-strong" />
                    <div className="flex h-full w-1/2">
                      {row.amountMinor > 0 ? <span className="h-full rounded-r-full bg-green" style={{ width: width * 2 + "%" }} /> : null}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </Card>

      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="font-display text-xl leading-tight">{group.simplifyDebts ? "Simplified transfer plan" : "Who owes whom"}</h2>
            <p className="mt-0.5 text-[0.8125rem] text-muted">
              {group.simplifyDebts ? "The fewest payments that settle everyone." : "Each transfer settles the full sum."}
            </p>
          </div>
          <Badge tone="outline">{group.currency}</Badge>
        </div>

        {transfers.length === 0 ? (
          <div className="mt-4">
            <EmptyState
              icon={<HandCoins className="size-6" />}
              title="Everyone is settled up"
              description="No payments are needed right now. Add an expense and ChipIn recalculates."
              className="py-10"
            />
          </div>
        ) : (
          <ul className="mt-4 divide-y divide-line">
            {transfers.map((transfer) => {
              const from = byMember.get(transfer.fromMemberId)?.member;
              const to = byMember.get(transfer.toMemberId)?.member;
              if (!from || !to) return null;
              return (
                <li key={transfer.fromMemberId + ":" + transfer.toMemberId + ":" + transfer.amountMinor} className="flex flex-wrap items-center gap-3 py-3">
                  <div className="flex items-center gap-1.5">
                    <Avatar name={from.name} color={from.avatarColor} src={from.avatarUrl} size={28} />
                    <span className="text-ink-soft" aria-hidden="true">→</span>
                    <Avatar name={to.name} color={to.avatarColor} src={to.avatarUrl} size={28} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[0.8125rem]">
                      <span className="font-medium">{from.name}</span> pays <span className="font-medium">{to.name}</span>
                    </p>
                    <p className="text-[0.6875rem] text-muted">
                      {from.userId === currentUserId ? "You pay" : to.userId === currentUserId ? "You receive" : "Between members"}
                    </p>
                  </div>
                  <span className={cn("numeric text-[0.9rem] font-semibold", to.userId === currentUserId ? "text-green-deep" : "text-ink")}>
                    {money(transfer.amountMinor, transfer.currency || group.currency)}
                  </span>
                  <SettleUpDialog
                    groupId={group.id}
                    currency={transfer.currency || group.currency}
                    people={people}
                    defaultFromMemberId={from.memberId}
                    defaultToMemberId={to.memberId}
                    defaultAmountMinor={transfer.amountMinor}
                    triggerAriaLabel={"Settle " + from.name + " paying " + to.name}
                  />
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
