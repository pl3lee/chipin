import type { ExpenseDTO, MemberRef } from "@chipin/contracts";
import { Avatar } from "@/components/ui/avatar";
import { BalanceAmount, Money } from "@/components/ledger/bits";
import { money } from "@/lib/format";

interface Row {
  member: MemberRef;
  paidMinor: number;
  shareMinor: number;
}

export function ExpenseSplitTable({ expense }: { expense: ExpenseDTO }) {
  const rows = new Map<string, Row>();
  const ensure = (member: MemberRef): Row => {
    const existing = rows.get(member.memberId);
    if (existing) return existing;
    const row: Row = { member, paidMinor: 0, shareMinor: 0 };
    rows.set(member.memberId, row);
    return row;
  };
  for (const payer of expense.payers) ensure(payer.member).paidMinor += payer.amountMinor;
  for (const share of expense.shares) ensure(share.member).shareMinor += share.amountMinor;
  const list = Array.from(rows.values()).sort((a, b) => b.paidMinor - a.paidMinor || b.shareMinor - a.shareMinor);

  return (
    <div>
      <table className="hidden w-full text-[0.8125rem] sm:table">
        <thead>
          <tr className="border-b border-line text-left text-[0.6875rem] uppercase tracking-[0.1em] text-muted">
            <th scope="col" className="py-2 pr-2 font-medium">Member</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">Paid</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">Share</th>
            <th scope="col" className="py-2 pl-2 text-right font-medium">Net</th>
          </tr>
        </thead>
        <tbody>
          {list.map((row) => (
            <tr key={row.member.memberId} className="border-b border-line/70 last:border-0">
              <th scope="row" className="py-2.5 pr-2 text-left font-normal">
                <span className="flex items-center gap-2">
                  <Avatar name={row.member.name} color={row.member.avatarColor} src={row.member.avatarUrl} size={24} />
                  <span className="truncate">{row.member.name}</span>
                  {row.member.isGhost ? <span className="text-[0.625rem] text-muted">guest</span> : null}
                </span>
              </th>
              <td className="px-2 py-2.5 text-right"><Money amountMinor={row.paidMinor} currency={expense.currency} /></td>
              <td className="px-2 py-2.5 text-right"><Money amountMinor={row.shareMinor} currency={expense.currency} /></td>
              <td className="py-2.5 pl-2 text-right">
                <BalanceAmount amountMinor={row.paidMinor - row.shareMinor} currency={expense.currency} className="font-medium" />
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <ul className="space-y-2 sm:hidden">
        {list.map((row) => {
          const net = row.paidMinor - row.shareMinor;
          return (
            <li key={row.member.memberId} className="rounded-xl border border-line px-3 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2">
                  <Avatar name={row.member.name} color={row.member.avatarColor} src={row.member.avatarUrl} size={24} />
                  <span className="truncate text-[0.8125rem] font-medium">{row.member.name}</span>
                </span>
                <BalanceAmount amountMinor={net} currency={expense.currency} className="font-semibold" />
              </div>
              <dl className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[0.6875rem] text-muted">
                <div className="flex items-center gap-1"><dt>Paid</dt><dd className="numeric text-ink-soft">{money(row.paidMinor, expense.currency)}</dd></div>
                <div className="flex items-center gap-1"><dt>Share</dt><dd className="numeric text-ink-soft">{money(row.shareMinor, expense.currency)}</dd></div>
                <div className="flex items-center gap-1"><dt>Net</dt><dd className="numeric text-ink-soft">{net >= 0 ? "+" : "−"}{money(Math.abs(net), expense.currency)}</dd></div>
              </dl>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
