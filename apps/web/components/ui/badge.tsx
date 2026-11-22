import * as React from "react";
import { cn } from "@/lib/utils";

type Tone = "neutral" | "green" | "coral" | "amber" | "outline";

const tones: Record<Tone, string> = {
  neutral: "bg-paper-deep text-ink-soft",
  green: "bg-green-soft text-green-deep",
  coral: "bg-coral-soft text-coral",
  amber: "bg-amber-soft text-amber",
  outline: "border border-line-strong text-muted",
};

export function Badge({ className, tone = "neutral", ...props }: React.HTMLAttributes<HTMLSpanElement> & { tone?: Tone }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.6875rem] font-semibold uppercase tracking-[0.06em]",
        tones[tone],
        className,
      )}
      {...props}
    />
  );
}
