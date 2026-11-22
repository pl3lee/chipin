import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowUpRight, Lock, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

/**
 * The single upgrade call-to-action for a Pro surface. It is a link (not a mutation) so a locked
 * page never fires a billing request on the user's behalf; activation lives on /pro.
 */
export function ProGate({
  title,
  description,
  perks,
  className,
  compact,
}: {
  title: string;
  description: string;
  perks?: string[];
  className?: string;
  compact?: boolean;
}) {
  return (
    <Card className={cn("relative overflow-hidden border-amber/30 bg-amber-soft/35", className)}>
      <div className="absolute inset-y-0 left-0 w-1 bg-amber/60" aria-hidden="true" />
      <div className={cn("flex flex-col gap-4", compact ? "p-4 sm:flex-row sm:items-center" : "p-5 sm:p-6")}>
        <div className="flex-1">
          <Badge tone="amber" className="mb-2">
            <Sparkles className="size-3" /> Pro
          </Badge>
          <h2 className={cn("font-display leading-tight", compact ? "text-xl" : "text-2xl")}>{title}</h2>
          <p className="mt-1 max-w-prose text-[0.8125rem] text-ink-soft/85">{description}</p>
          {perks && perks.length > 0 ? (
            <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[0.75rem] text-ink-soft/75">
              {perks.map((perk) => (
                <li key={perk} className="flex items-center gap-1.5">
                  <span className="size-1 rounded-full bg-amber" aria-hidden="true" />
                  {perk}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        <div className={cn("shrink-0", compact ? "" : "sm:self-center")}>
          <Link
            href="/pro"
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-ink px-4 text-[0.8125rem] font-medium text-paper transition-colors hover:bg-green-deep focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green/40 focus-visible:ring-offset-2 focus-visible:ring-offset-paper"
          >
            Upgrade to Pro <ArrowUpRight className="size-3.5" />
          </Link>
          <p className="mt-1.5 text-center text-[0.6875rem] text-muted">$4.99/mo · cancel anytime</p>
        </div>
      </div>
    </Card>
  );
}

/** A blurred placeholder that keeps a locked chart's footprint without inventing numbers. */
export function LockedChart({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div
      className={cn("relative overflow-hidden rounded-xl border border-dashed border-line-strong/70 bg-paper/60", className)}
      aria-label={`${label} — available on Pro`}
    >
      <div aria-hidden="true" className="select-none opacity-60 blur-[6px]">
        {children ?? <FakeChartBars />}
      </div>
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-paper/40">
        <Lock className="size-4 text-muted" aria-hidden="true" />
        <p className="text-[0.75rem] font-medium text-ink-soft">{label}</p>
        <p className="text-[0.6875rem] text-muted">Unlocks with Pro</p>
      </div>
    </div>
  );
}

function FakeChartBars() {
  const heights = [42, 64, 38, 78, 56, 90, 47, 70, 33];
  return (
    <div className="flex h-full items-end gap-2 px-5 pb-5 pt-8">
      {heights.map((height, index) => (
        <div key={index} className="flex-1 rounded-t-sm bg-green/25" style={{ height: `${height}%` }} />
      ))}
    </div>
  );
}

/** Inline note for a client surface that got a 402 mid-action. */
export function ProRequiredNote({ message }: { message: string }) {
  return (
    <p className="rounded-lg bg-amber-soft px-3 py-2 text-[0.75rem] text-amber">
      {message}{" "}
      <Link href="/pro" className="font-semibold underline underline-offset-2">
        See Pro
      </Link>
    </p>
  );
}
