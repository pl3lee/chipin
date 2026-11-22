import Link from "next/link";
import { HandCoins, Plus } from "lucide-react";
import type { GroupDetailDTO } from "@chipin/contracts";
import { AvatarStack } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BalanceAmount, groupTypeLabel } from "@/components/ledger/bits";
import { formatDate } from "@/lib/format";

export function GroupHeader({ group, myBalanceMinor }: { group: GroupDetailDTO; myBalanceMinor: number }) {
  const people =
    group.membersPreview && group.membersPreview.length > 0
      ? group.membersPreview
      : group.members.map((member) => ({
          memberId: member.memberId,
          userId: member.userId,
          name: member.name,
          avatarColor: member.avatarColor,
          avatarUrl: member.avatarUrl,
          isGhost: member.isGhost,
        }));
  return (
    <div className="mb-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[0.6875rem] uppercase tracking-[0.16em] text-muted">
            {groupTypeLabel(group.type)} · {group.memberCount} {group.memberCount === 1 ? "person" : "people"} · {group.currency}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-display text-3xl leading-tight break-words">
              <span aria-hidden="true">{group.emoji}</span> {group.name}
            </h1>
            {group.archivedAt ? <Badge tone="neutral">Archived</Badge> : null}
          </div>
          <p className="mt-1 text-[0.875rem] text-muted">
            Started {formatDate(group.createdAt, { year: "numeric" })}
            {group.simplifyDebts ? " · debts simplified" : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" asChild>
            <Link href={"/groups/" + group.id + "?tab=balances"}>
              <HandCoins className="size-4" /> Settle up
            </Link>
          </Button>
          <Button asChild>
            <Link href={"/expenses/new?groupId=" + group.id}>
              <Plus className="size-4" /> Add expense
            </Link>
          </Button>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-card/70 px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <AvatarStack people={people} size={28} max={5} />
          <p className="text-[0.75rem] text-muted">
            {people.length > 0 ? people.map((person) => person.name.split(" ")[0]).slice(0, 3).join(", ") : ""}
            {group.memberCount > 3 ? " and " + (group.memberCount - 3) + " more" : ""}
          </p>
        </div>
        <div className="text-right">
          <p className="text-[0.6875rem] uppercase tracking-[0.12em] text-muted">Your balance</p>
          <BalanceAmount amountMinor={myBalanceMinor} currency={group.currency} className="font-display text-2xl leading-none" />
        </div>
      </div>
    </div>
  );
}
