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
 *
 * A single month draws as one slim bar rather than a flat line across the card: a wall of fill reads
 * like a broken chart.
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

  const single = points.length === 1;
  const max = Math.max(...points.map((point) => point.amountMinor), 1);
  const step = single ? 0 : 100 / (points.length - 1);
  const yFor = (amountMinor: number) => 100 - (amountMinor / max) * 88 - 6;
  const coordinates = single
    ? []
    : points.map((point, index) => ({ x: index * step, y: yFor(point.amountMinor) }));
  const singleY = yFor(points[0]!.amountMinor);

  const line = coordinates
    .map((coordinate, index) => `${index === 0 ? "M" : "L"}${coordinate.x.toFixed(2)} ${coordinate.y.toFixed(2)}`)
    .join(" ");
  const area = single
    ? ""
    : `${line} L${coordinates[coordinates.length - 1]?.x.toFixed(2) ?? "100"} 100 L${coordinates[0]?.x.toFixed(2) ?? "0"} 100 Z`;
  const dots = single ? [{ x: 50, y: singleY }] : coordinates;
  const grid = [0, 25, 50, 75, 100];

  return (
    <div>
      <div className="flex gap-3">
        <div className="flex flex-col justify-between pb-6 pt-1 text-right text-[0.625rem] text-muted">
          <span className="numeric">{money(max, currency, { compact: true })}</span>
          <span className="numeric">{money(Math.round(max / 2), currency, { compact: true })}</span>
          <span className="numeric">0</span>
        </div>
        <div className="flex min-w-0 flex-1 flex-col" style={{ height }}>
          <div className="relative flex-1">
            <svg
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              className="absolute inset-0 h-full w-full overflow-visible"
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
              {single ? (
                <rect x="40" y={singleY} width="20" height={Math.max(0, 100 - singleY)} fill="url(#trend-fill)" />
              ) : (
                <>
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
                </>
              )}
            </svg>
            <div className="absolute inset-0" aria-hidden="true">
              {dots.map((coordinate, index) => {
                const point = points[index] ?? points[0]!;
                return (
                  <span
                    key={point.month}
                    title={`${monthLabel(point.month)} · ${money(point.amountMinor, currency)}`}
                    className="absolute size-[7px] -translate-x-1/2 -translate-y-1/2 rounded-full border border-card bg-green"
                    style={{ left: `${coordinate.x}%`, top: `${coordinate.y}%` }}
                  />
                );
              })}
            </div>
          </div>
          <div className={`mt-2 flex text-[0.625rem] uppercase tracking-[0.08em] text-muted ${single ? "justify-center" : "justify-between"}`}>
            {points.map((point, index) => (
              <span key={point.month} className={single || index === 0 || index === points.length - 1 ? "" : "hidden sm:inline"}>
                {monthLabel(point.month)}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
