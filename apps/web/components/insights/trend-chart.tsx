import { money } from "@/lib/format";
import { monthLabel } from "@/lib/format";

export interface TrendPoint {
  month: string;
  amountMinor: number;
}

/**
 * Monthly trend as a thin area/line drawn by hand. Geometry lives in a 0–100 viewBox mapped with
 * preserveAspectRatio="none" and non-scaling strokes, so it stretches to any width while the line
 * stays exactly 1.5px. Dots and labels are HTML so they never distort.
 */
export function TrendChart({
  points,
  currency,
  height = 200,
  ariaLabel = "Monthly spending trend",
}: {
  points: TrendPoint[];
  currency: string;
  height?: number;
  ariaLabel?: string;
}) {
  if (points.length === 0) {
    return (
      <div className="flex h-[200px] items-center justify-center rounded-xl border border-dashed border-line-strong/70 text-[0.8125rem] text-muted">
        No spending in this range yet.
      </div>
    );
  }

  const max = Math.max(...points.map((point) => point.amountMinor), 1);
  const step = points.length > 1 ? 100 / (points.length - 1) : 0;
  const singleY = 100 - (points[0]!.amountMinor / max) * 88 - 6;
  // A single month still deserves a line: draw it flat across the card instead of a lone dot.
  const coordinates =
    points.length > 1
      ? points.map((point, index) => ({ x: index * step, y: 100 - (point.amountMinor / max) * 88 - 6 }))
      : [{ x: 0, y: singleY }, { x: 100, y: singleY }];
  const dots = points.length > 1 ? coordinates : [{ x: 50, y: singleY }];

  const line = coordinates.map((coordinate, index) => `${index === 0 ? "M" : "L"}${coordinate.x.toFixed(2)} ${coordinate.y.toFixed(2)}`).join(" ");
  const area = `${line} L${coordinates[coordinates.length - 1]?.x.toFixed(2) ?? "100"} 100 L${coordinates[0]?.x.toFixed(2) ?? "0"} 100 Z`;
  const grid = [0, 25, 50, 75, 100];

  return (
    <div>
      <div className="flex gap-3">
        <div className="flex flex-col justify-between pb-6 pt-1 text-right text-[0.625rem] text-muted">
          <span className="numeric">{money(max, currency, { compact: true })}</span>
          <span className="numeric">{money(Math.round(max / 2), currency, { compact: true })}</span>
          <span className="numeric">0</span>
        </div>
        <div className="relative min-w-0 flex-1" style={{ height }}>
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="absolute inset-x-0 top-0 h-[calc(100%-1.5rem)] w-full overflow-visible"
            role="img"
            aria-label={`${ariaLabel}: ${points.map((point) => `${monthLabel(point.month)} ${money(point.amountMinor, currency)}`).join(", ")}`}
          >
            <defs>
              <linearGradient id="trend-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#17624a" stopOpacity="0.18" />
                <stop offset="100%" stopColor="#17624a" stopOpacity="0.01" />
              </linearGradient>
            </defs>
            {grid.map((y) => (
              <line
                key={y}
                x1="0"
                x2="100"
                y1={y}
                y2={y}
                stroke="#e3dccb"
                strokeWidth="1"
                strokeDasharray={y === 100 ? undefined : "2 3"}
                vectorEffect="non-scaling-stroke"
              />
            ))}
            <path d={area} fill="url(#trend-fill)" />
            <path
              d={line}
              fill="none"
              stroke="#17624a"
              strokeWidth="1.5"
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          <div className="absolute inset-x-0 top-0 h-[calc(100%-1.5rem)]" aria-hidden="true">
            {dots.map((coordinate, index) => (
              <span
                key={points.length > 1 ? points[index]?.month ?? index : points[0]?.month ?? index}
                title={`${monthLabel(points.length > 1 ? points[index]?.month ?? "" : points[0]?.month ?? "")} · ${money(points.length > 1 ? points[index]?.amountMinor ?? 0 : points[0]?.amountMinor ?? 0, currency)}`}
                className="absolute size-[7px] -translate-x-1/2 -translate-y-1/2 rounded-full border border-card bg-green"
                style={{ left: `${coordinate.x}%`, top: `${coordinate.y}%` }}
              />
            ))}
          </div>
          <div className="mt-2 flex justify-between text-[0.625rem] uppercase tracking-[0.08em] text-muted">
            {points.map((point, index) => (
              <span key={point.month} className={index === 0 || index === points.length - 1 ? "" : "hidden sm:inline"}>
                {monthLabel(point.month)}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
