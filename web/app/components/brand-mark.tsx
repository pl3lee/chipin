import { Link } from "react-router"

import { cn } from "~/lib/utils"

export function BrandMark({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="currentColor"
      stroke="currentColor"
      strokeLinejoin="round"
      strokeWidth="16"
      viewBox="-8 -8 486 636"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path d="M 0 20 Q 0 0 20 0 H 450 Q 470 0 470 20 V 43.1 L 169.4 343.8 L 0 194.7 Z" />
      <path d="M 0 327.9 L 173.7 480.8 L 470 184.6 V 566 L 411.2 620 L 352.5 566 L 293.8 620 L 235 566 L 176.2 620 L 117.5 566 L 58.8 620 L 0 566 Z" />
    </svg>
  )
}

export function BrandLogo({
  className,
  to = "/",
}: {
  className?: string
  to?: string
}) {
  return (
    <Link
      className={cn(
        "flex min-h-11 w-fit items-center gap-2.5 rounded-sm",
        className
      )}
      to={to}
    >
      <span className="flex size-8 shrink-0 items-center justify-center rounded-[9px] bg-primary text-primary-foreground">
        <BrandMark className="h-5" />
      </span>
      <span className="font-heading font-semibold text-[1.35rem] tracking-tight">
        ChipIn
      </span>
    </Link>
  )
}
