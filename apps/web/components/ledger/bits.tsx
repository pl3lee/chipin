import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowUpRight, Sparkles } from "lucide-react";
import { money, signedMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export function Money({ amountMinor, currency, className }: { amountMinor: number; currency: string; className?: string }) {
  return <span className={cn("numeric", className)}>{money(amountMinor, currency)}</span>;
}

/** Signed money with the house colour language: green = owed to you, coral = you owe. */
export function BalanceAmount({
  amountMinor,
  currency,
  className,
  neutralClassName,
}: {
  amountMinor: number;
  currency: string;
  className?: string;
  neutralClassName?: string;
}) {
  const tone = amountMinor > 0 ? "text-green-deep" : amountMinor < 0 ? "text-coral" : (neutralClassName ?? "text-muted");
  return <span className={cn("numeric", tone, className)}>{signedMoney(amountMinor, currency)}</span>;
}

export function StatCard({
  label,
  value,
  hint,
  tone = "ink",
  icon,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: "ink" | "green" | "coral";
  icon?: ReactNode;
}) {
  const toneClass = tone === "green" ? "text-green-deep" : tone === "coral" ? "text-coral" : "text-ink";
  return (
    <Card className="relative overflow-hidden p-5">
      <div className="flex items-start justify-between gap-3">
        <p className="text-[0.6875rem] uppercase tracking-[0.14em] text-muted">{label}</p>
        {icon ? <span className="text-muted/70">{icon}</span> : null}
      </div>
      <p className={cn("numeric mt-3 font-display text-[2.15rem] leading-none", toneClass)}>{value}</p>
      {hint ? <p className="mt-2 text-[0.75rem] text-muted">{hint}</p> : null}
    </Card>
  );
}

export function SectionHeading({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 className="font-display text-xl leading-tight">{title}</h2>
        {description ? <p className="mt-0.5 text-[0.8125rem] text-muted">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function groupTypeLabel(type: "trip" | "house" | "couple" | "other"): string {
  return type === "trip" ? "Trip" : type === "house" ? "Household" : type === "couple" ? "Couple" : "Other";
}

export function groupTypeEmoji(type: "trip" | "house" | "couple" | "other"): string {
  return type === "trip" ? "🏝️" : type === "house" ? "🏠" : type === "couple" ? "💞" : "🧾";
}

/** Shown in place of a Pro-only control, never as a broken one. */
export function ProGate({
  title,
  description,
  features = [],
  className,
}: {
  title: string;
  description?: string;
  features?: string[];
  className?: string;
}) {
  return (
    <Card className={cn("overflow-hidden", className)}>
      <div className="border-b border-amber/20 bg-amber-soft/60 px-5 py-4">
        <Badge tone="amber" className="mb-2">
          <Sparkles className="size-3" /> Pro
        </Badge>
        <p className="font-display text-xl leading-tight">{title}</p>
        {description ? <p className="mt-1 max-w-md text-[0.8125rem] text-ink-soft/80">{description}</p> : null}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-4 p-5">
        {features.length > 0 ? (
          <ul className="space-y-1.5 text-[0.8125rem] text-ink-soft">
            {features.map((feature) => (
              <li key={feature} className="flex items-center gap-2">
                <span className="size-1.5 rounded-full bg-amber" aria-hidden="true" />
                {feature}
              </li>
            ))}
          </ul>
        ) : (
          <span className="text-[0.8125rem] text-muted">Unlock every ChipIn feature.</span>
        )}
        <Button asChild variant="secondary">
          <Link href="/pro">
            Upgrade to Pro <ArrowUpRight className="size-4" />
          </Link>
        </Button>
      </div>
    </Card>
  );
}

/** Inline paywall used inside dialogs/forms after a 402. */
export function ProRequiredNote({ message }: { message?: string }) {
  return (
    <div className="rounded-xl border border-amber/30 bg-amber-soft/60 p-3 text-[0.8125rem]">
      <p className="font-semibold text-amber">This is a Pro feature</p>
      <p className="mt-0.5 text-ink-soft/80">{message ?? "Upgrade to turn it on — nothing else changes."}</p>
      <Link href="/pro" className="mt-2 inline-flex items-center gap-1 font-medium text-green-deep underline underline-offset-2">
        See what Pro includes <ArrowUpRight className="size-3.5" />
      </Link>
    </div>
  );
}
