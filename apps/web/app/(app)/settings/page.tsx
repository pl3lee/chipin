import { PageHeader } from "@/components/page-header";
import { SettingsTabs } from "@/components/settings/settings-tabs";
import { requireSession } from "@/lib/session";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const { user, entitlements } = await requireSession();
  const authMode: "simple" | "password" = (process.env.AUTH_MODE ?? "simple") === "password" ? "password" : "simple";

  return (
    <div className="animate-rise">
      <PageHeader
        eyebrow="Account"
        title="Settings"
        subtitle="Profile, money defaults, notifications, plan, security and the data you can take with you."
      />
      <div className="max-w-3xl">
        <SettingsTabs user={user} entitlements={entitlements} authMode={authMode} />
      </div>
    </div>
  );
}
