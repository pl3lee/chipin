import { PageHeader } from "@/components/page-header";
import { SettingsTabs } from "@/components/settings/settings-tabs";
import { authMode } from "@chipin/core/identity";
import { requireSession } from "@/lib/session";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const { user, entitlements } = await requireSession();
  const mode = authMode();

  return (
    <div className="animate-rise">
      <PageHeader
        eyebrow="Account"
        title="Settings"
        subtitle="Profile, money defaults, notifications, plan, security and the data you can take with you."
      />
      <div className="max-w-3xl">
        <SettingsTabs user={user} entitlements={entitlements} authMode={mode} />
      </div>
    </div>
  );
}
