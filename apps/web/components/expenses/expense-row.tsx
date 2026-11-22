import Link from "next/link";
import { MessageSquare, Paperclip } from "lucide-react";
import type { ExpenseSummaryDTO, MemberRef } from "@chipin/contracts";
import { CategoryIcon } from "@/components/ledger/category-icon";
import { money } from "@/lib/format";
import { cn } from "@/lib/utils";

export function payerLabel(payers: MemberRef[]): string {
  const names = payers.map((payer) => payer.name.split(" ")[0] ?? payer.name);
  if (names.length === 0) return "No payer";
  if (names.length === 1) return names[0] ?? "";
  if (names.length === 2) return (names[0] ?? "") + " and " + (names[1] ?? "");
  return (names[0] ?? "") + " +" + (names.length - 1);
}

function dayParts(iso: string): { day: string; weekday: string; dateTime: string } {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return { day: "–", weekday: "", dateTime: iso };
  return {
    day: String(date.getDate()),
    weekday: new Intl.DateTimeFormat("en-US", { weekday: "short" }).format(date),
    dateTime: iso,
  };
}

export function ExpenseRow({
  expense,
  showGroup = false,
  showDate = true,
  className,
}: {
  expense: ExpenseSummaryDTO;
  showGroup?: boolean;
  showDate?: boolean;
  className?: string;
}) {
  const day = dayParts(expense.spentAt);
  const meta = [
    showGroup && expense.groupName ? expense.groupName : null,
    "Paid by " + payerLabel(expense.paidBy),
  ].filter(Boolean);
  return (
    <Link
      href={"/expenses/" + expense.id}
      className={cn(
        "flex min-w-0 items-center gap-3 px-3 py-3 transition-colors hover:bg-paper-deep/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green/30 sm:px-4",
        className,
      )}
    >
      {showDate ? (
        <time dateTime={day.dateTime} className="w-9 shrink-0 text-center">
          <span className="numeric block font-display text-lg leading-none">{day.day}</span>
          <span className="block text-[0.5625rem] uppercase tracking-[0.08em] text-muted">{day.weekday}</span>
        </time>
      ) : null}
      <CategoryIcon category={expense.category} size={36} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[0.9rem] font-medium text-ink">{expense.description}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[0.6875rem] text-muted">
          <span className="truncate">{meta.join(" · ")}</span>
          {expense.commentCount > 0 ? (
            <span className="inline-flex items-center gap-1" aria-label={expense.commentCount + " comments"}>
              <MessageSquare className="size-3" aria-hidden="true" /> {expense.commentCount}
            </span>
          ) : null}
          {expense.attachmentCount > 0 ? (
            <span className="inline-flex items-center gap-1" aria-label={expense.attachmentCount + " attachments"}>
              <Paperclip className="size-3" aria-hidden="true" /> {expense.attachmentCount}
            </span>
          ) : null}
          {expense.deletedAt ? <span className="text-coral">Deleted</span> : null}
        </p>
      </div>
      <div className="shrink-0 text-right">
        <p className="numeric text-[0.9rem] font-semibold">{money(expense.amountMinor, expense.currency)}</p>
        <p className="numeric text-[0.6875rem] text-muted">you {money(Math.abs(expense.myShareMinor), expense.currency)}</p>
      </div>
    </Link>
  );
}
