import Link from "next/link";
import { cn } from "@/lib/utils";

export type GroupTab = "expenses" | "balances" | "totals" | "settings";

export function parseGroupTab(value: string | string[] | undefined): GroupTab {
  const tab = Array.isArray(value) ? value[0] : value;
  return tab === "balances" || tab === "totals" || tab === "settings" ? tab : "expenses";
}

export function GroupTabs({ groupId, active, expenseCount }: { groupId: string; active: GroupTab; expenseCount?: number }) {
  const tabs: { key: GroupTab; label: string; count?: number }[] = [
    { key: "expenses", label: "Expenses", count: expenseCount },
    { key: "balances", label: "Balances" },
    { key: "totals", label: "Totals" },
    { key: "settings", label: "Settings" },
  ];
  return (
    <nav
      aria-label="Group sections"
      className="mb-6 flex gap-1 overflow-x-auto rounded-xl border border-line bg-paper-deep/60 p-1"
    >
      {tabs.map((tab) => (
        <Link
          key={tab.key}
          href={"/groups/" + groupId + "?tab=" + tab.key}
          aria-current={active === tab.key ? "page" : undefined}
          className={cn(
            "flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-[0.8125rem] font-medium text-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green/30",
            active === tab.key ? "bg-card text-ink shadow-sm" : "hover:bg-paper-deep hover:text-ink",
          )}
        >
          {tab.label}
          {typeof tab.count === "number" && tab.count > 0 ? (
            <span className={cn("numeric rounded-full px-1.5 py-0.5 text-[0.625rem]", active === tab.key ? "bg-paper-deep text-ink-soft" : "bg-card/60")}>
              {tab.count}
            </span>
          ) : null}
        </Link>
      ))}
    </nav>
  );
}
