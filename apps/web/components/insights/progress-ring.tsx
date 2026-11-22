import { cn } from "@/lib/utils";

/**
 * A budget ring: a paper track, a spending arc, and a hairline tick where the period has got to.
 * Over-budget turns coral; the tick is what makes "pace" readable at a glance.
 */
export function ProgressRing({
  value,
  pace,
  size = 76,
  stroke = 6,
  label,
}: {
  /** Percent of the budget already spent (can exceed 100). */
  value: number;
  /** Percent of the period elapsed (0–100). */
  pace?: number | null;
  size?: number;
  stroke?: number;
  label?: string;
}) {
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.min(Math.max(value, 0), 100);
  const over = value > 100;
  const near = !over && value > 80;
  const color = over ? "#d9553a" : near ? "#c98a1f" : "#17624a";
  const arc = (clamped / 100) * circumference;

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} role="img" aria-label={`${label ?? "Budget"}: ${Math.round(value)}% used`}>
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="#efe8da" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${arc} ${circumference - arc}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
        {typeof pace === "number" && pace > 0 && pace < 100 ? (
          <line
            x1={size / 2}
            y1={stroke / 2 - 1}
            x2={size / 2}
            y2={stroke / 2 + 5}
            stroke="#17150f"
            strokeWidth="1.5"
            strokeLinecap="round"
            transform={`rotate(${(pace / 100) * 360} ${size / 2} ${size / 2})`}
          />
        ) : null}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
        <span className={cn("numeric text-[0.8125rem] font-semibold", over ? "text-coral" : "text-ink")}>
          {Math.round(value)}%
        </span>
        <span className="mt-0.5 text-[0.5rem] uppercase tracking-[0.1em] text-muted">used</span>
      </div>
    </div>
  );
}
