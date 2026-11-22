"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  Activity,
  BarChart3,
  Bell,
  Bot,
  ChevronDown,
  CircleDollarSign,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  Search,
  Settings,
  Sparkles,
  Users,
  Wallet,
  X,
} from "lucide-react";
import type { Entitlements, UserDTO } from "@chipin/contracts";
import { Logo } from "@/components/brand";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { apiClient } from "@/lib/api-client";

const nav = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/groups", label: "Groups", icon: Users },
  { href: "/friends", label: "Friends", icon: CircleDollarSign },
  { href: "/activity", label: "Activity", icon: Activity },
  { href: "/notifications", label: "Notifications", icon: Bell },
  { href: "/insights", label: "Insights", icon: BarChart3, pro: true },
];

export function AppShell({
  user,
  entitlements,
  children,
}: {
  user: UserDTO;
  entitlements: Entitlements;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  async function signOut() {
    await apiClient("/auth/logout", { method: "POST" }).catch(() => undefined);
    window.location.href = "/";
  }

  const sidebar = (
    <div className="flex h-full flex-col gap-6 p-4">
      <div className="flex items-center justify-between px-1">
        <Link href="/dashboard"><Logo /></Link>
        <button className="lg:hidden" onClick={() => setMobileOpen(false)} aria-label="Close menu"><X className="size-4" /></button>
      </div>

      <Link
        href="/expenses/new"
        className="flex h-10 items-center justify-center gap-2 rounded-xl bg-green text-sm font-medium text-white transition-colors hover:bg-green-deep"
      >
        <Plus className="size-4" /> New expense
      </Link>

      <nav className="flex flex-col gap-0.5">
        {nav.map((item) => {
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              className={cn(
                "flex items-center gap-2.5 rounded-xl px-3 py-2 text-[0.8125rem] font-medium transition-colors",
                active ? "bg-card text-ink shadow-sm" : "text-ink-soft hover:bg-paper-deep",
              )}
            >
              <item.icon className="size-4" strokeWidth={1.8} />
              {item.label}
              {item.pro && user.plan === "free" ? <Badge tone="amber" className="ml-auto text-[0.5625rem]">Pro</Badge> : null}
            </Link>
          );
        })}
      </nav>

      <div className="mt-auto space-y-3">
        {user.plan === "free" ? (
          <Link href="/pro" className="block rounded-xl border border-amber/30 bg-amber-soft/60 p-3 transition-colors hover:bg-amber-soft">
            <p className="flex items-center gap-1.5 text-[0.75rem] font-semibold text-amber"><Sparkles className="size-3.5" /> Go Pro</p>
            <p className="mt-0.5 text-[0.6875rem] text-ink-soft/80">Charts, budgets, recurring bills, exports.</p>
          </Link>
        ) : (
          <div className="rounded-xl border border-green/25 bg-green-soft/50 p-3">
            <p className="flex items-center gap-1.5 text-[0.75rem] font-semibold text-green-deep"><Sparkles className="size-3.5" /> Pro plan</p>
            <p className="mt-0.5 text-[0.6875rem] text-green-deep/70">Every feature is on.</p>
          </div>
        )}

        <Link href="/settings/agents" className="flex items-center gap-2 rounded-xl px-3 py-2 text-[0.75rem] text-ink-soft hover:bg-paper-deep">
          <Bot className="size-3.5" /> Agent access
        </Link>

        <div className="border-t border-line pt-3">
          <div className="flex items-center gap-2.5 rounded-xl px-1 py-1">
            <Avatar name={user.name} color={user.avatarColor} src={user.avatarUrl} size={32} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[0.8125rem] font-medium">{user.name}</p>
              <p className="truncate text-[0.6875rem] text-muted">{user.email}</p>
            </div>
            <Link href="/settings" className="rounded-lg p-1.5 text-muted hover:bg-paper-deep hover:text-ink" aria-label="Settings"><Settings className="size-4" /></Link>
            <button onClick={signOut} className="rounded-lg p-1.5 text-muted hover:bg-paper-deep hover:text-ink" aria-label="Sign out"><LogOut className="size-4" /></button>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[248px_1fr]">
      <aside className="sticky top-0 hidden h-dvh border-r border-line bg-paper-deep/40 lg:block">{sidebar}</aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-ink/35" onClick={() => setMobileOpen(false)} />
          <div className="absolute left-0 top-0 h-full w-72 border-r border-line bg-paper">{sidebar}</div>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-line bg-paper/85 px-4 backdrop-blur lg:hidden">
          <button onClick={() => setMobileOpen(true)} aria-label="Open menu"><Menu className="size-5" /></button>
          <Link href="/dashboard"><Logo size={22} /></Link>
          <Link href="/notifications" aria-label="Notifications" className="ml-auto rounded-lg p-2 text-muted hover:bg-paper-deep"><Bell className="size-4" /></Link>
          <Link href="/search" aria-label="Search" className="rounded-lg p-2 text-muted hover:bg-paper-deep"><Search className="size-4" /></Link>
        </header>
        <main className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-10 lg:py-8">{children}</main>
      </div>
    </div>
  );
}
