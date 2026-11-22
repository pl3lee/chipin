import Link from "next/link";
import { Suspense } from "react";
import { Users } from "lucide-react";
import { requireSession } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { GroupCard } from "@/components/groups/group-card";
import { NewGroupDialog } from "@/components/groups/new-group-dialog";
import { getGroupCards } from "@/components/ledger/data";
import { GroupCardsSkeleton } from "@/components/ledger/skeletons";
import { SectionHeading } from "@/components/ledger/bits";

export const metadata = { title: "Groups" };

async function GroupsBody() {
  const cards = await getGroupCards(12);
  const active = cards.filter((card) => !card.group.archivedAt);
  const archived = cards.filter((card) => card.group.archivedAt);

  if (cards.length === 0) {
    return (
      <EmptyState
        icon={<Users className="size-6" />}
        title="No groups yet"
        description="A group is a shared ledger for a trip, a household, or the people you split with."
        action={
          <NewGroupDialog trigger={<Button>Create your first group</Button>} />
        }
      />
    );
  }

  return (
    <div className="space-y-8">
      <section aria-label="Active groups">
        {active.length === 0 ? (
          <Card className="p-6 text-center">
            <p className="font-display text-xl">Every group is archived.</p>
            <p className="mt-1 text-[0.8125rem] text-muted">Restore one below, or start a new ledger.</p>
          </Card>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {active.map((card) => (
              <GroupCard key={card.group.id} group={card.group} detail={card.detail} />
            ))}
          </div>
        )}
      </section>

      {archived.length > 0 ? (
        <section aria-label="Archived groups">
          <details className="rounded-[var(--radius-card)] border border-line bg-card/60 p-4">
            <summary className="cursor-pointer text-[0.8125rem] font-medium text-ink-soft">
              Archived groups <span className="text-muted">({archived.length})</span>
            </summary>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {archived.map((card) => (
                <GroupCard key={card.group.id} group={card.group} detail={card.detail} />
              ))}
            </div>
          </details>
        </section>
      ) : null}
    </div>
  );
}

export default async function GroupsPage() {
  const session = await requireSession();
  return (
    <div className="animate-rise">
      <PageHeader
        eyebrow="Shared ledgers"
        title="Groups"
        subtitle="Trips, households, couples, and everything with a shared wallet."
        actions={
          <NewGroupDialog
            defaultCurrency={session.user.defaultCurrency}
            trigger={
              <Button>
                <Users className="size-4" /> New group
              </Button>
            }
          />
        }
      />
      <Suspense fallback={<GroupCardsSkeleton count={6} />}>
        <GroupsBody />
      </Suspense>
      <div className="mt-10">
        <SectionHeading
          title="How groups work"
          description="Every expense records who paid and who shared it. Balances fall out of those two facts."
        />
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          {[
            { title: "Add people", body: "Invite by email or add a guest who is not on ChipIn yet." },
            { title: "Log expenses", body: "One payer or many, split six different ways." },
            { title: "Settle cleanly", body: "ChipIn reduces the debts to the fewest possible payments." },
          ].map((item) => (
            <Card key={item.title} className="p-4">
              <p className="text-[0.8125rem] font-semibold">{item.title}</p>
              <p className="mt-1 text-[0.75rem] text-muted">{item.body}</p>
            </Card>
          ))}
        </div>
      </div>
      <p className="mt-6 text-[0.75rem] text-muted">
        Looking for a specific expense?
        <Link href="/expenses" className="ml-1 text-green-deep underline underline-offset-2">
          Browse the shared ledger
        </Link>
        .
      </p>
    </div>
  );
}
