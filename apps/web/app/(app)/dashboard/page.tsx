import Link from "next/link";
import { Suspense } from "react";
import { Plus, Users } from "lucide-react";
import { requireSession } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { DashboardGroups, DashboardRecent, DashboardSettleStrip, DashboardStats } from "@/components/ledger/dashboard";
import { GroupCardsSkeleton, ListSkeleton, StatsSkeleton, StripSkeleton } from "@/components/ledger/skeletons";
import { NewGroupDialog } from "@/components/groups/new-group-dialog";

export const metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const session = await requireSession();
  const firstName = session.user.name.split(" ")[0] ?? session.user.name;
  const today = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric" }).format(new Date());

  return (
    <div className="animate-rise">
      <PageHeader
        eyebrow={today}
        title={"Hey, " + firstName}
        subtitle="Here is where everything stands — balances, groups, and what changed lately."
        actions={
          <>
            <NewGroupDialog
              defaultCurrency={session.user.defaultCurrency}
              trigger={
                <Button variant="secondary">
                  <Users className="size-4" /> New group
                </Button>
              }
            />
            <Button asChild>
              <Link href="/expenses/new">
                <Plus className="size-4" /> Add expense
              </Link>
            </Button>
          </>
        }
      />

      <Suspense fallback={<StatsSkeleton />}>
        <DashboardStats defaultCurrency={session.user.defaultCurrency} />
      </Suspense>

      <Suspense fallback={<StripSkeleton />}>
        <DashboardSettleStrip />
      </Suspense>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1.1fr_0.9fr] [&>*]:min-w-0">
        <Suspense fallback={<GroupCardsSkeleton count={4} />}>
          <DashboardGroups />
        </Suspense>
        <Suspense fallback={<ListSkeleton />}>
          <DashboardRecent />
        </Suspense>
      </div>
    </div>
  );
}
