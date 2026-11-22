import { requireSession } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { Card } from "@/components/ui/card";
import { LayoutDashboard } from "lucide-react";

export const metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const { user } = await requireSession();
  const firstName = user.name.split(" ")[0] ?? user.name;
  return (
    <div className="animate-rise">
      <PageHeader eyebrow="Overview" title={`Hey, ${firstName}`} subtitle="Balances, recent activity, and what needs your attention." />
      <div className="grid gap-4 md:grid-cols-3">
        {["You are owed", "You owe", "Net this month"].map((label) => (
          <Card key={label} className="p-5">
            <p className="text-[0.6875rem] uppercase tracking-[0.14em] text-muted">{label}</p>
            <p className="numeric mt-2 font-display text-3xl">—</p>
          </Card>
        ))}
      </div>
      <div className="mt-6">
        <EmptyState
          icon={<LayoutDashboard className="size-6" />}
          title="Dashboard wiring lands here"
          description="Balance summaries, group cards, and the activity stream are built by the UI workers against the API contract."
        />
      </div>
    </div>
  );
}
