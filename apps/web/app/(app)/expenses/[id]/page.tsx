import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, FileText, MessageSquare, Paperclip, Repeat, Users } from "lucide-react";
import { requireSession } from "@/lib/session";
import { getExpense } from "@/components/ledger/data";
import { CategoryIcon } from "@/components/ledger/category-icon";
import { numberField } from "@/components/ledger/types";
import { BalanceAmount, Money } from "@/components/ledger/bits";
import { ExpenseActions } from "@/components/expenses/expense-actions";
import { ExpenseComments } from "@/components/expenses/expense-comments";
import { ExpenseSplitTable } from "@/components/expenses/expense-split-table";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { formatDate, formatDateTime, money, relativeTime } from "@/lib/format";

const SPLIT_LABELS: Record<string, string> = {
  equal: "Split equally",
  shares: "Split by shares",
  percent: "Split by percentage",
  exact: "Exact amounts",
  adjustment: "Adjustments",
  itemized: "Itemized",
};

function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 py-1.5 text-[0.8125rem]">
      <dt className="shrink-0 text-muted">{label}</dt>
      <dd className="min-w-0 text-right">{children}</dd>
    </div>
  );
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const expense = await getExpense(id);
  return { title: expense?.description ?? "Expense" };
}

export default async function ExpensePage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession();
  const { id } = await params;
  const expense = await getExpense(id);
  if (!expense) notFound();

  const groupHref = expense.groupId ? "/groups/" + expense.groupId : "/expenses";
  const revisionCount = numberField(expense, ["revisionCount", "revisions", "revisionHistoryCount"]);
  const edited = expense.updatedAt !== expense.createdAt;
  const categoryName = expense.category?.name ?? "Expense";

  return (
    <div className="animate-rise mx-auto max-w-5xl">
      <Link href={groupHref} className="inline-flex items-center gap-1 text-[0.75rem] text-muted transition-colors hover:text-ink">
        <ArrowLeft className="size-3.5" aria-hidden="true" />
        {expense.groupName ?? "All expenses"}
      </Link>

      {expense.deletedAt ? (
        <div className="mt-3 rounded-xl border border-coral/30 bg-coral-soft px-3 py-2 text-[0.8125rem] text-coral">
          This expense was deleted {relativeTime(expense.deletedAt)}. It no longer affects balances.
        </div>
      ) : null}

      <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3">
          <CategoryIcon category={expense.category} size={46} />
          <div className="min-w-0">
            <p className="text-[0.6875rem] uppercase tracking-[0.16em] text-muted">
              {categoryName} · {formatDate(expense.spentAt, { year: "numeric" })}
            </p>
            <h1 className="font-display text-3xl leading-tight break-words">{expense.description}</h1>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <p className="text-[0.75rem] text-muted">
                Added by {expense.createdBy?.name ?? "someone"} · {relativeTime(expense.createdAt)}
              </p>
              {expense.reimbursable ? <Badge tone="green">Reimbursable</Badge> : null}
              {expense.recurringId ? (
                <Badge tone="amber">
                  <Repeat className="size-3" /> Recurring
                </Badge>
              ) : null}
              {typeof revisionCount === "number" && revisionCount > 0 ? (
                <Badge tone="outline">{revisionCount} {revisionCount === 1 ? "revision" : "revisions"}</Badge>
              ) : edited ? (
                <Badge tone="outline">Edited</Badge>
              ) : null}
            </div>
          </div>
        </div>

        <div className="flex flex-col items-end gap-2">
          <p className="numeric font-display text-4xl leading-none">{money(expense.amountMinor, expense.currency)}</p>
          {expense.baseCurrency !== expense.currency ? (
            <p className="text-[0.75rem] text-muted">
              ≈ {money(expense.baseAmountMinor, expense.baseCurrency)} · rate {Number(expense.fxRate).toFixed(4)}
            </p>
          ) : null}
          <div className="mt-1">
            <ExpenseActions expenseId={expense.id} deleted={Boolean(expense.deletedAt)} backHref={groupHref} />
          </div>
        </div>
      </div>

      <div className="mt-6 grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="space-y-5">
          <Card className="p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-xl leading-tight">Paid by</h2>
              <Badge tone="outline">
                {expense.payers.length === 1 ? "One payer" : expense.payers.length + " payers"}
              </Badge>
            </div>
            <ul className="mt-3 divide-y divide-line">
              {expense.payers.map((payer) => (
                <li key={payer.member.memberId} className="flex items-center gap-3 py-2.5">
                  <Avatar name={payer.member.name} color={payer.member.avatarColor} src={payer.member.avatarUrl} size={30} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[0.8125rem] font-medium">
                      {payer.member.name}
                      {payer.member.userId === session.user.id ? <span className="ml-1 text-[0.6875rem] font-normal text-muted">you</span> : null}
                    </p>
                    <p className="text-[0.6875rem] text-muted">{payer.member.isGhost ? "Guest" : "ChipIn member"}</p>
                  </div>
                  <Money amountMinor={payer.amountMinor} currency={expense.currency} className="font-medium" />
                </li>
              ))}
            </ul>
          </Card>

          <Card className="p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-xl leading-tight">How it splits</h2>
              <div className="flex items-center gap-2">
                <Badge tone="neutral">{SPLIT_LABELS[expense.splitMethod] ?? expense.splitMethod}</Badge>
                <Badge tone="outline">{expense.currency}</Badge>
              </div>
            </div>
            <div className="mt-3">
              <ExpenseSplitTable expense={expense} />
            </div>
            <p className="mt-3 border-t border-line pt-3 text-[0.6875rem] text-muted">
              Net is what each person paid minus their share. Positive means the group owes them.
            </p>
          </Card>

          {expense.items.length > 0 ? (
            <Card className="p-5">
              <h2 className="font-display text-xl leading-tight">Items</h2>
              <ul className="mt-3 divide-y divide-line">
                {expense.items.map((item) => (
                  <li key={item.id} className="py-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-[0.8125rem] font-medium">
                          {item.name}
                          {item.quantity > 1 ? <span className="ml-1 text-[0.6875rem] text-muted">× {item.quantity}</span> : null}
                        </p>
                        <p className="mt-0.5 text-[0.6875rem] text-muted">
                          {item.sharedBy.length > 0 ? item.sharedBy.map((member) => member.name.split(" ")[0]).join(", ") : "Nobody assigned"}
                        </p>
                      </div>
                      <Money amountMinor={item.amountMinor} currency={expense.currency} className="text-[0.8125rem] font-medium" />
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}

          {expense.notes ? (
            <Card className="p-5">
              <h2 className="font-display text-xl leading-tight">Notes</h2>
              <p className="mt-2 whitespace-pre-wrap break-words text-[0.8125rem] text-ink-soft">{expense.notes}</p>
            </Card>
          ) : null}

          {expense.attachments.length > 0 ? (
            <Card className="p-5">
              <h2 className="flex items-center gap-2 font-display text-xl leading-tight">
                <Paperclip className="size-4 text-muted" aria-hidden="true" /> Receipt
              </h2>
              <ul className="mt-3 grid gap-3 sm:grid-cols-2">
                {expense.attachments.map((attachment) => (
                  <li key={attachment.id}>
                    {attachment.mimeType.startsWith("image/") ? (
                      <a href={attachment.url} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-xl border border-line">
                        <img src={attachment.url} alt={"Receipt " + attachment.filename} className="max-h-56 w-full object-cover" />
                      </a>
                    ) : (
                      <a
                        href={attachment.url}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center gap-2 rounded-xl border border-line px-3 py-2.5 text-[0.8125rem] text-green-deep underline underline-offset-2"
                      >
                        <FileText className="size-4" aria-hidden="true" /> {attachment.filename}
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
        </div>

        <aside className="space-y-5">
          <Card className="p-5">
            <h2 className="font-display text-xl leading-tight">Details</h2>
            <dl className="mt-2 divide-y divide-line/70">
              <DetailRow label="Date">{formatDate(expense.spentAt, { year: "numeric" })}</DetailRow>
              <DetailRow label="Group">
                {expense.groupId ? (
                  <Link href={groupHref} className="text-green-deep underline underline-offset-2">
                    {expense.groupName ?? "Group"}
                  </Link>
                ) : (
                  "No group"
                )}
              </DetailRow>
              <DetailRow label="Split">{SPLIT_LABELS[expense.splitMethod] ?? expense.splitMethod}</DetailRow>
              <DetailRow label="Currency">{expense.currency}</DetailRow>
              <DetailRow label="Added">{formatDateTime(expense.createdAt)}</DetailRow>
              {edited ? <DetailRow label="Updated">{formatDateTime(expense.updatedAt)}</DetailRow> : null}
              <DetailRow label="Your net">
                {typeof expense.myShareMinor === "number" ? (
                  <BalanceAmount amountMinor={expense.myShareMinor} currency={expense.currency} className="font-medium" />
                ) : (
                  <span className="text-muted">—</span>
                )}
              </DetailRow>
              <DetailRow label="Comments">
                <span className="inline-flex items-center gap-1 text-muted">
                  <MessageSquare className="size-3" aria-hidden="true" /> {expense.commentCount}
                </span>
              </DetailRow>
            </dl>
          </Card>

          <Card className="p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 font-display text-xl leading-tight">
                <MessageSquare className="size-4 text-muted" aria-hidden="true" /> Comments
              </h2>
              <Badge tone="outline">{expense.comments?.length ?? expense.commentCount}</Badge>
            </div>
            <div className="mt-3">
              <ExpenseComments expenseId={expense.id} comments={expense.comments ?? []} currentUserId={session.user.id} />
            </div>
          </Card>

          {expense.groupId ? (
            <Card className="p-4">
              <p className="flex items-center gap-1.5 text-[0.75rem] text-muted">
                <Users className="size-3.5" aria-hidden="true" /> Shared with the group
              </p>
              <p className="mt-1 text-[0.6875rem] text-muted">Everyone in the group can see this expense, its comments and its receipt.</p>
            </Card>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
