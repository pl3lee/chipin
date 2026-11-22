import { requireSession } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const { user } = await requireSession();
  return (
    <div className="animate-rise">
      <PageHeader eyebrow="Account" title="Settings" subtitle="Profile, currency, notifications, plan and security." />
      <Card className="p-5">
        <h2 className="text-[0.95rem] font-semibold">Profile</h2>
        <dl className="mt-3 grid gap-2 text-[0.8125rem] sm:grid-cols-2">
          <div><dt className="text-muted">Name</dt><dd>{user.name}</dd></div>
          <div><dt className="text-muted">Email</dt><dd>{user.email}</dd></div>
          <div><dt className="text-muted">Default currency</dt><dd>{user.defaultCurrency}</dd></div>
          <div><dt className="text-muted">Plan</dt><dd className="capitalize">{user.plan}</dd></div>
        </dl>
      </Card>
      <Card className="mt-4 flex items-center justify-between p-5">
        <div>
          <p className="text-[0.9rem] font-medium">Simplify debts by default</p>
          <p className="text-[0.75rem] text-muted">Collapse the transfer graph when a group settles up.</p>
        </div>
        <Switch defaultChecked={user.simplifyDebts} />
      </Card>
    </div>
  );
}
