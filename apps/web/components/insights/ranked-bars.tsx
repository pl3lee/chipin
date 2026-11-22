import { money } from "@/lib/format";

export interface RankedItem {
  key: string;
  label: string;
  amountMinor: number;
  color?: string;
  emoji?: string;
}

/**
 * Horizontal ranked bars for the by-group / by-member splits. Bars are thin rules on paper, not
 * filled chart furniture, so the numbers stay the loudest thing on the card.
 */
export function RankedBars({
  items,
  currency,
  emptyLabel = "Nothing to split in this range.",
  max: maxOverride,
}: {
  items: RankedItem[];
  currency: string;
  emptyLabel?: string;
  max?: number;
}) {
  if (items.length === 0) {
    return <p className="py-6 text-center text-[0.8125rem] text-muted">{emptyLabel}</p>;
  }
  const max = Math.max(maxOverride ?? 0, ...items.map((item) => item.amountMinor), 1);
  const total = items.reduce((sum, item) => sum + item.amountMinor, 0);

  return (
    <ul className="space-y-3">
      {items.map((item) => {
        const width = Math.max(2, Math.round((item.amountMinor / max) * 100));
        return (
          <li key={item.key}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="flex min-w-0 items-center gap-2 text-[0.8125rem] text-ink-soft">
                {item.emoji ? <span aria-hidden="true">{item.emoji}</span> : null}
                {item.color ? <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: item.color }} aria-hidden="true" /> : null}
                <span className="truncate">{item.label}</span>
              </span>
              <span className="flex shrink-0 items-baseline gap-2">
                {total > 0 ? <span className="numeric text-[0.6875rem] text-muted">{Math.round((item.amountMinor / total) * 100)}%</span> : null}
                <span className="numeric text-[0.8125rem]">{money(item.amountMinor, currency)}</span>
              </span>
            </div>
            <div className="mt-1.5 h-[3px] w-full overflow-hidden rounded-full bg-paper-deep">
              <div
                className="h-full rounded-full transition-[width]"
                style={{ width: `${width}%`, backgroundColor: item.color ?? "#17624a" }}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
