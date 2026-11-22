import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Check } from "lucide-react";
import { requireSession } from "@/lib/session";
import { UpgradeButton } from "@/components/upgrade-button";

export const metadata = { title: "Pro" };

const perks = [
  "Unlimited expenses and groups",
  "Insights, charts and month-over-month deltas",
  "Budgets with pace tracking",
  "Recurring expenses",
  "Multi-currency with live rates",
  "Receipt attachments and itemizing",
  "CSV + full account export",
  "Settle-up reminders",
  "Custom categories and saved searches",
];

export default async function ProPage() {
  const { user } = await requireSession();
  return (
    <div className="animate-rise">
      <PageHeader eyebrow="Plan" title="ChipIn Pro" subtitle="Every feature on this page is already built. Pro turns the limits off." />
      <div className="grid gap-4 md:grid-cols-[1.2fr_0.8fr]">
        <Card className="p-6">
          <Badge tone={user.plan === "pro" ? "green" : "amber"}>{user.plan === "pro" ? "Active" : "Free plan"}</Badge>
          <h2 className="mt-3 font-display text-3xl">The whole product.</h2>
          <ul className="mt-5 grid gap-2 sm:grid-cols-2">
            {perks.map((perk) => (
              <li key={perk} className="flex items-start gap-2 text-[0.8125rem] text-ink-soft">
                <Check className="mt-0.5 size-4 shrink-0 text-green" /> {perk}
              </li>
            ))}
          </ul>
        </Card>
        <Card className="flex flex-col justify-between p-6">
          <div>
            <p className="text-[0.6875rem] uppercase tracking-[0.14em] text-muted">Monthly</p>
            <p className="numeric mt-1 font-display text-5xl">$4<span className="text-2xl">.99</span></p>
            <p className="mt-1 text-[0.75rem] text-muted">per month, cancel whenever. No ads, no data selling.</p>
          </div>
          <div className="mt-6">
            {user.plan === "pro" ? (
              <p className="rounded-xl bg-green-soft px-3 py-2 text-center text-[0.8125rem] text-green-deep">Pro is active on this account.</p>
            ) : (
              <UpgradeButton />
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
