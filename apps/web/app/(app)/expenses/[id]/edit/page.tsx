import { notFound } from "next/navigation";
import Link from "next/link";
import { requireSession } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { getCategories, getExpense, getGroup, getGroups } from "@/components/ledger/data";
import { ExpenseEditor, type EditorMember } from "@/components/expenses/editor/expense-editor";

export const metadata = { title: "Edit expense" };

export default async function EditExpensePage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession();
  const { id } = await params;
  const expense = await getExpense(id);
  if (!expense || expense.deletedAt) notFound();

  const [groups, categories, detail] = await Promise.all([
    getGroups(),
    getCategories(),
    expense.groupId ? getGroup(expense.groupId) : Promise.resolve(null),
  ]);
  const members: EditorMember[] = (detail?.members ?? []).map((member) => ({
    memberId: member.memberId,
    name: member.name,
    avatarColor: member.avatarColor,
    avatarUrl: member.avatarUrl,
    userId: member.userId,
    isGhost: member.isGhost,
  }));

  return (
    <div className="animate-rise mx-auto max-w-5xl">
      <PageHeader
        eyebrow={expense.groupName ?? "Expense"}
        title="Edit expense"
        subtitle={expense.description}
        actions={
          <Button variant="ghost" asChild>
            <Link href={"/expenses/" + expense.id}>Back to expense</Link>
          </Button>
        }
      />
      <ExpenseEditor
        mode="edit"
        expenseId={expense.id}
        currentUserId={session.user.id}
        canUseRecurring={session.entitlements.limits.canUseRecurring}
        canUseAttachments={session.entitlements.limits.canUseAttachments}
        canUseMultiCurrency={session.entitlements.limits.canUseMultiCurrency}
        groups={groups.map((group) => ({
          id: group.id,
          name: group.name,
          emoji: group.emoji,
          currency: group.currency,
          defaultSplitMethod: group.defaultSplitMethod,
        }))}
        categories={categories}
        initialGroupId={expense.groupId}
        initialMembers={members}
        initialGroup={detail}
        expense={expense}
      />
    </div>
  );
}
