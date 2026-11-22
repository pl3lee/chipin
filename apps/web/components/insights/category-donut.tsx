import { money } from "@/lib/format";

export interface DonutSlice {
  key: string;
  label: string;
  amountMinor: number;
  share: number;
  color: string;
}

/**
 * Hand-drawn donut: a hairline track, slices with a paper gap, and a serif total in the centre.
 * Pure SVG so it keeps its weight at any size and cannot inherit recharts' default theme.
 */
export function CategoryDonut({
  slices,
  totalMinor,
  currency,
  caption,
  size = 188,
}: {
  slices: DonutSlice[];
  totalMinor: number;
  currency: string;
  caption?: string;
  size?: number;
}) {
  const stroke = 17;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const gap = slices.length > 1 ? 3 : 0;
  let cursor = 0;

  return (
    <div className="flex flex-col items-center gap-6 sm:flex-row sm:items-center">
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg
          viewBox={`0 0 ${size} ${size}`}
          width={size}
          height={size}
          role="img"
          aria-label={`Spending by category: ${slices.map((slice) => `${slice.label} ${Math.round(slice.share * 100)}%`).join(", ")}`}
        >
          <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="#efe8da" strokeWidth={stroke} />
          {slices.map((slice) => {
            const length = Math.max(0, slice.share * circumference - gap);
            const dashOffset = -cursor;
            cursor += slice.share * circumference;
            return (
              <circle
                key={slice.key}
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke={slice.color}
                strokeWidth={stroke}
                strokeDasharray={`${length} ${circumference - length}`}
                strokeDashoffset={dashOffset}
                transform={`rotate(-90 ${size / 2} ${size / 2})`}
              >
                <title>{`${slice.label}: ${money(slice.amountMinor, currency)} (${Math.round(slice.share * 100)}%)`}</title>
              </circle>
            );
          })}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-[0.625rem] uppercase tracking-[0.14em] text-muted">{caption ?? "Total"}</span>
          <span className="numeric font-display text-[1.35rem] leading-tight">{money(totalMinor, currency)}</span>
        </div>
      </div>

      <ul className="w-full min-w-0 flex-1 space-y-2">
        {slices.length === 0 ? <li className="text-[0.8125rem] text-muted">No categorised spending in this range.</li> : null}
        {slices.map((slice) => (
          <li key={slice.key} className="flex items-baseline gap-2 text-[0.8125rem]">
            <span className="mt-0.5 size-2 shrink-0 rounded-full" style={{ backgroundColor: slice.color }} aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate text-ink-soft">{slice.label}</span>
            <span className="numeric shrink-0 text-[0.75rem] text-muted">{Math.round(slice.share * 100)}%</span>
            <span className="numeric w-[4.75rem] shrink-0 text-right text-[0.8125rem]">{money(slice.amountMinor, currency)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
