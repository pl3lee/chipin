import { Link } from "react-router"

import { cn } from "~/lib/utils"

type LegalLink = {
  label: string
  to: string
}

export const legalLinks: readonly LegalLink[] = [
  { label: "Privacy policy", to: "/privacy" },
  { label: "Terms of use", to: "/terms" },
  { label: "Support", to: "/support" },
]

export function LegalLinks({ className }: { className?: string }) {
  return (
    <nav
      aria-label="Policy and support"
      className={cn(
        "flex flex-wrap items-center gap-x-4 gap-y-1 text-muted-foreground text-xs",
        className
      )}
    >
      {legalLinks.map((link) => (
        <Link
          className="inline-flex min-h-11 items-center rounded-sm underline decoration-border underline-offset-4 transition-colors hover:text-foreground hover:decoration-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 sm:min-h-0"
          key={link.to}
          to={link.to}
        >
          {link.label}
        </Link>
      ))}
    </nav>
  )
}
