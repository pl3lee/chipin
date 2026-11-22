import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center rounded-[var(--radius-card)] border border-dashed border-line-strong/80 bg-card/50 px-6 py-14 text-center", className)}>
      {icon ? <div className="mb-3 text-muted">{icon}</div> : null}
      <p className="text-[0.95rem] font-semibold text-ink">{title}</p>
      {description ? <p className="mt-1 max-w-sm text-[0.8125rem] text-muted">{description}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
