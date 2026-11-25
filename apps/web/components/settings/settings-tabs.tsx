"use client";

import type { Entitlements, UserDTO } from "@chipin/contracts";
import { Bell, CreditCard, Database, SlidersHorizontal, User, ShieldCheck } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ProfilePanel } from "./profile-panel";
import { PreferencesPanel } from "./preferences-panel";
import { NotificationsPanel } from "./notifications-panel";
import { PlanPanel } from "./plan-panel";
import { SecurityPanel } from "./security-panel";
import { DataPanel } from "./data-panel";

const TABS = [
  { value: "profile", label: "Profile", icon: User },
  { value: "preferences", label: "Preferences", icon: SlidersHorizontal },
  { value: "notifications", label: "Notifications", icon: Bell },
  { value: "plan", label: "Plan", icon: CreditCard },
  { value: "security", label: "Security", icon: ShieldCheck },
  { value: "data", label: "Data", icon: Database },
];

export function SettingsTabs({
  user,
  entitlements,
  authMode = "simple",
}: {
  user: UserDTO;
  entitlements: Entitlements;
  authMode?: "google" | "simple" | "password";
}) {
  return (
    <Tabs defaultValue="profile">
      <TabsList
        aria-label="Settings sections"
        className="mb-5 flex w-full justify-start gap-1 overflow-x-auto p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {TABS.map((tab) => (
          <TabsTrigger key={tab.value} value={tab.value} className="shrink-0 gap-1.5 whitespace-nowrap">
            <tab.icon className="size-3.5" strokeWidth={1.8} />
            {tab.label}
          </TabsTrigger>
        ))}
      </TabsList>

      <TabsContent value="profile" className="animate-rise">
        <ProfilePanel user={user} />
      </TabsContent>
      <TabsContent value="preferences" className="animate-rise">
        <PreferencesPanel user={user} />
      </TabsContent>
      <TabsContent value="notifications" className="animate-rise">
        <NotificationsPanel user={user} />
      </TabsContent>
      <TabsContent value="plan" className="animate-rise">
        <PlanPanel user={user} entitlements={entitlements} />
      </TabsContent>
      <TabsContent value="security" className="animate-rise">
        <SecurityPanel authMode={authMode} />
      </TabsContent>
      <TabsContent value="data" className="animate-rise">
        <DataPanel canExport={entitlements.limits.canExport} />
      </TabsContent>
    </Tabs>
  );
}
