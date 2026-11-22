import type { ReactNode } from "react";

export function PageHeader({
  title,
  subtitle,
  actions,
  eyebrow,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  eyebrow?: string;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        {eyebrow ? <p className="text-[0.6875rem] uppercase tracking-[0.16em] text-muted">{eyebrow}</p> : null}
        <h1 className="font-display text-3xl leading-tight">{title}</h1>
        {subtitle ? <p className="mt-1 max-w-xl text-[0.875rem] text-muted">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
    </div>
  );
}
