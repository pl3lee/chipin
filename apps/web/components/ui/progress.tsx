import { cn } from "@/lib/utils";

export function Progress({ value, tone = "green", className }: { value: number; tone?: "green" | "coral" | "amber"; className?: string }) {
  const clamped = Math.min(100, Math.max(0, value));
  const color = tone === "coral" ? "bg-coral" : tone === "amber" ? "bg-amber" : "bg-green";
  return (
    <div className={cn("h-2 w-full overflow-hidden rounded-full bg-paper-deep", className)} role="progressbar" aria-valuenow={Math.round(clamped)} aria-valuemin={0} aria-valuemax={100}>
      <div className={cn("h-full rounded-full transition-[width]", color)} style={{ width: `${clamped}%` }} />
    </div>
  );
}
