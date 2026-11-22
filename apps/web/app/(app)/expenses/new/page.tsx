import Link from "next/link";
import { Users } from "lucide-react";
import { requireSession } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { first, getCategories, getGroup, getGroups } from "@/components/ledger/data";
import { ExpenseEditor, type EditorMember } from "@/components/expenses/editor/expense-editor";
import { NewGroupDialog } from "@/components/groups/new-group-dialog";

export const metadata = { title: "New expense" };

export default async function NewExpensePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requireSession();
  const query = await searchParams;
  const requestedGroupId = first(query.groupId);
  const groups = await getGroups();
  const activeGroups = groups.filter((group) => !group.archivedAt);
  const groupId = requestedGroupId && activeGroups.some((group) => group.id === requestedGroupId) ? requestedGroupId : null;

  if (activeGroups.length === 0) {
    return (
      <div className="animate-rise mx-auto max-w-2xl">
        <PageHeader eyebrow="Ledger" title="New expense" subtitle="Every expense lives in a group, so start there." />
        <EmptyState
          icon={<Users className="size-6" />}
          title="Create a group first"
          description="A group is the shared ledger that holds expenses, balances and settle-ups."
          action={
            <NewGroupDialog
              defaultCurrency={session.user.defaultCurrency}
              trigger={<Button>Create a group</Button>}
            />
          }
        />
      </div>
    );
  }

  const [categories, detail] = await Promise.all([getCategories(), groupId ? getGroup(groupId) : Promise.resolve(null)]);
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
        eyebrow="Ledger"
        title="New expense"
        subtitle="Who paid, who shared it, and how to split it."
        actions={
          groupId ? (
            <Button variant="ghost" asChild>
              <Link href={"/groups/" + groupId}>Back to group</Link>
            </Button>
          ) : undefined
        }
      />
      <ExpenseEditor
        mode="create"
        currentUserId={session.user.id}
        canUseRecurring={session.entitlements.limits.canUseRecurring}
        canUseAttachments={session.entitlements.limits.canUseAttachments}
        canUseMultiCurrency={session.entitlements.limits.canUseMultiCurrency}
        groups={activeGroups.map((group) => ({
          id: group.id,
          name: group.name,
          emoji: group.emoji,
          currency: group.currency,
          defaultSplitMethod: group.defaultSplitMethod,
        }))}
        categories={categories}
        initialGroupId={groupId}
        initialMembers={members}
        initialGroup={detail}
        expense={null}
      />
    </div>
  );
}
