import Link from "next/link";
import { ArrowUpRight, HandCoins, Receipt, Users } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { BalanceAmount, Money, SectionHeading, StatCard } from "@/components/ledger/bits";
import { getBalances, getExpenses, getGroupCards } from "@/components/ledger/data";
import { groupTransfers } from "@/components/ledger/types";
import { SettleUpDialog } from "@/components/ledger/settle-up-dialog";
import { ExpenseRow } from "@/components/expenses/expense-row";
import { GroupCard } from "@/components/groups/group-card";
import { NewGroupDialog } from "@/components/groups/new-group-dialog";
import { money } from "@/lib/format";

export async function DashboardStats({ defaultCurrency }: { defaultCurrency: string }) {
  const [balances, cards] = await Promise.all([getBalances(undefined, defaultCurrency), getGroupCards(6)]);
  const active = cards.filter((card) => !card.group.archivedAt);
  const fallbackOwed = active.reduce((sum, card) => (card.group.myBalanceMinor > 0 ? sum + card.group.myBalanceMinor : sum), 0);
  const fallbackOwe = active.reduce((sum, card) => (card.group.myBalanceMinor < 0 ? sum - card.group.myBalanceMinor : sum), 0);
  const fallbackNet = fallbackOwed - fallbackOwe;
  const view = balances?.usable ? balances : null;
  const currency = view?.currency ?? defaultCurrency;
  const owed = view?.owedToYouMinor ?? fallbackOwed;
  const owe = view?.youOweMinor ?? fallbackOwe;
  const netThisMonth = view?.netThisMonthMinor ?? null;
  const net = view?.netMinor ?? fallbackNet;
  const groupsLabel = active.length === 1 ? "Across 1 group" : "Across " + active.length + " groups";

  return (
    <div className="grid gap-4 md:grid-cols-3">
      <StatCard
        label="You are owed"
        value={<span className="text-green-deep">{money(owed, currency)}</span>}
        hint={groupsLabel}
        tone="green"
        icon={<ArrowUpRight className="size-4" />}
      />
      <StatCard
        label="You owe"
        value={<span className="text-coral">{money(owe, currency)}</span>}
        hint={owe === 0 ? "Nothing outstanding" : "Settle from the strip below"}
        tone="coral"
        icon={<HandCoins className="size-4" />}
      />
      <StatCard
        label={netThisMonth === null ? "Net across groups" : "Net this month"}
        value={<BalanceAmount amountMinor={netThisMonth ?? net} currency={currency} className="font-display text-[2.15rem] leading-none" neutralClassName="text-ink" />}
        hint={netThisMonth === null ? "Sum of every group balance" : "Including all settled payments"}
        icon={<Receipt className="size-4" />}
      />
    </div>
  );
}

export async function DashboardSettleStrip() {
  const cards = await getGroupCards(6);
  const suggestions = cards.flatMap((card) => {
    if (!card.detail || card.group.archivedAt) return [];
    const members = new Map(card.detail.members.map((member) => [member.memberId, member]));
    return groupTransfers(card.detail, null)
      .slice(0, 2)
      .flatMap((transfer) => {
        const from = members.get(transfer.fromMemberId);
        const to = members.get(transfer.toMemberId);
        if (!from || !to) return [];
        return [{ group: card.group, detail: card.detail, transfer, from, to }];
      });
  });
  const shown = suggestions.slice(0, 3);
  if (shown.length === 0) return null;

  return (
    <section aria-labelledby="settle-strip-title" className="mt-6">
      <Card className="overflow-hidden border-green/20 bg-green-soft/40">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div>
            <h2 id="settle-strip-title" className="font-display text-lg leading-tight">
              Settle up
            </h2>
            <p className="text-[0.75rem] text-ink-soft/80">The shortest path to even, across your groups.</p>
          </div>
          <Button variant="ghost" size="sm" asChild>
            <Link href="/groups">All groups</Link>
          </Button>
        </div>
        <ul className="divide-y divide-green/15 border-t border-green/15 bg-card/70">
          {shown.map(({ group, detail, transfer, from, to }) => (
            <li
              key={group.id + ":" + transfer.fromMemberId + ":" + transfer.toMemberId}
              className="flex flex-wrap items-center gap-3 px-4 py-3"
            >
              <span className="flex items-center gap-1.5">
                <Avatar name={from.name} color={from.avatarColor} src={from.avatarUrl} size={28} />
                <span className="text-muted" aria-hidden="true">→</span>
                <Avatar name={to.name} color={to.avatarColor} src={to.avatarUrl} size={28} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[0.8125rem]">
                  <span className="font-medium">{from.name}</span> pays <span className="font-medium">{to.name}</span>
                </p>
                <p className="truncate text-[0.6875rem] text-muted">
                  {group.emoji} {group.name}
                </p>
              </div>
              <span className="numeric text-[0.9rem] font-semibold">{money(transfer.amountMinor, transfer.currency || group.currency)}</span>
              <SettleUpDialog
                groupId={group.id}
                currency={transfer.currency || group.currency}
                people={(detail?.members ?? []).map((member) => ({ memberId: member.memberId, name: member.name, avatarColor: member.avatarColor }))}
                defaultFromMemberId={from.memberId}
                defaultToMemberId={to.memberId}
                defaultAmountMinor={transfer.amountMinor}
                triggerAriaLabel={"Settle " + from.name + " paying " + to.name + " in " + group.name}
              />
            </li>
          ))}
        </ul>
      </Card>
    </section>
  );
}

export async function DashboardGroups() {
  const cards = await getGroupCards(6);
  const active = cards.filter((card) => !card.group.archivedAt).slice(0, 4);

  if (cards.length === 0) {
    return (
      <section aria-labelledby="dashboard-groups-title">
        <SectionHeading title="Your groups" />
        <Card className="grain mt-3 overflow-hidden p-6">
          <p className="text-[0.6875rem] uppercase tracking-[0.16em] text-muted">Welcome to ChipIn</p>
          <h2 id="dashboard-groups-title" className="mt-1 font-display text-2xl leading-tight">
            Start with the people you split with.
          </h2>
          <p className="mt-1 max-w-md text-[0.8125rem] text-muted">
            A group is a shared ledger — a trip, a flat, a couple. Add expenses and ChipIn keeps every balance straight.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <NewGroupDialog
              trigger={
                <Button>
                  <Users className="size-4" /> Create your first group
                </Button>
              }
            />
            <Button variant="secondary" asChild>
              <Link href="/expenses/new">Add an expense</Link>
            </Button>
          </div>
        </Card>
      </section>
    );
  }

  return (
    <section aria-labelledby="dashboard-groups-title">
      <SectionHeading
        title="Your groups"
        action={
          <Button variant="ghost" size="sm" asChild>
            <Link href="/groups">View all</Link>
          </Button>
        }
      />
      {active.length === 0 ? (
        <Card className="mt-3 p-5 text-[0.8125rem] text-muted">
          All your groups are archived.{" "}
          <Link href="/groups" className="text-green-deep underline underline-offset-2">
            See them and restore one
          </Link>
          .
        </Card>
      ) : null}
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {active.map((card) => (
          <GroupCard key={card.group.id} group={card.group} detail={card.detail} />
        ))}
      </div>
      {cards.length > active.length ? (
        <p className="mt-3 text-[0.75rem] text-muted">
          {cards.length - active.length} more {cards.length - active.length === 1 ? "group" : "groups"} in
          <Link href="/groups" className="ml-1 text-green-deep underline underline-offset-2">all groups</Link>.
        </p>
      ) : null}
    </section>
  );
}

export async function DashboardRecent() {
  const page = await getExpenses({ limit: 8 });
  return (
    <section aria-labelledby="dashboard-recent-title">
      <SectionHeading
        title="Recent expenses"
        action={
          page.items.length > 0 ? (
            <Button variant="ghost" size="sm" asChild>
              <Link href="/expenses">View all</Link>
            </Button>
          ) : undefined
        }
      />
      {page.items.length === 0 ? (
        <div className="mt-3">
          <EmptyState
            icon={<Receipt className="size-6" />}
            title="No expenses yet"
            description="Add the first one — a coffee, a cab, rent — and it shows up here."
            action={
              <Button asChild size="sm">
                <Link href="/expenses/new">Add an expense</Link>
              </Button>
            }
          />
        </div>
      ) : (
        <Card className="mt-3 divide-y divide-line overflow-hidden">
          {page.items.map((expense) => (
            <ExpenseRow key={expense.id} expense={expense} showGroup />
          ))}
        </Card>
      )}
      {page.nextCursor ? (
        <p className="mt-2 text-[0.6875rem] text-muted">
          <Link href="/expenses" className="text-green-deep underline underline-offset-2">
            See every expense
          </Link>
        </p>
      ) : null}
    </section>
  );
}
