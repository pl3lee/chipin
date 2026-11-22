import Link from "next/link";
import type { GroupDetailDTO, GroupSummaryDTO } from "@chipin/contracts";
import { AvatarStack } from "@/components/ui/avatar";
import { Card } from "@/components/ui/card";
import { BalanceAmount, groupTypeLabel } from "@/components/ledger/bits";
import { formatDate, relativeTime } from "@/lib/format";

function balanceHint(amountMinor: number): string {
  if (amountMinor > 0) return "you are owed";
  if (amountMinor < 0) return "you owe";
  return "settled up";
}

export function GroupCard({
  group,
  detail,
}: {
  group: GroupSummaryDTO;
  detail: GroupDetailDTO | null;
}) {
  const people =
    detail?.membersPreview && detail.membersPreview.length > 0
      ? detail.membersPreview
      : (detail?.members ?? []).map((member) => ({
          memberId: member.memberId,
          userId: member.userId,
          name: member.name,
          avatarColor: member.avatarColor,
          avatarUrl: member.avatarUrl,
          isGhost: member.isGhost,
        }));
  return (
    <Link
      href={"/groups/" + group.id}
      className="group block rounded-[var(--radius-card)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green/40 focus-visible:ring-offset-2 focus-visible:ring-offset-paper"
      aria-label={group.name + " · " + balanceHint(group.myBalanceMinor)}
    >
      <Card className="h-full p-5 transition-[box-shadow,transform] duration-200 group-hover:-translate-y-0.5 group-hover:shadow-[var(--shadow-pop)]">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-paper-deep text-xl" aria-hidden="true">
              {group.emoji}
            </span>
            <div className="min-w-0">
              <p className="truncate font-display text-lg leading-tight">{group.name}</p>
              <p className="mt-0.5 text-[0.75rem] text-muted">
                {groupTypeLabel(group.type)} · {group.memberCount} {group.memberCount === 1 ? "person" : "people"}
              </p>
            </div>
          </div>
          <div className="shrink-0 text-right">
            <BalanceAmount amountMinor={group.myBalanceMinor} currency={group.currency} className="text-[1.05rem] font-semibold" />
            <p className="text-[0.6875rem] text-muted">{balanceHint(group.myBalanceMinor)}</p>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
          {people.length > 0 ? (
            <AvatarStack people={people} size={24} max={4} />
          ) : (
            <span className="text-[0.6875rem] text-muted">{group.memberCount} members</span>
          )}
          <span className="text-[0.6875rem] text-muted">
            {group.lastActivityAt ? "Active " + relativeTime(group.lastActivityAt) : "No expenses yet"}
          </span>
        </div>
        <p className="mt-2 text-[0.6875rem] text-muted/80">
          {group.archivedAt ? "Archived " + formatDate(group.archivedAt, { year: "numeric" }) : "Created " + formatDate(group.createdAt)}
        </p>
      </Card>
    </Link>
  );
}
