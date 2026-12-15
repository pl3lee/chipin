import { Link } from "react-router"

import { cn } from "~/lib/utils"

import { LegalLinks } from "./legal-links"

const footerLinkClassName =
  "inline-flex min-h-11 items-center rounded-sm underline-offset-4 transition-colors hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 sm:min-h-0"

export function PublicFooter({
  className,
  showSupportEmail = false,
}: {
  className?: string
  showSupportEmail?: boolean
}) {
  return (
    <footer
      className={cn(
        "border-border border-t pt-5 text-muted-foreground text-xs",
        className
      )}
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p>ChipIn. Receipt paper for shared money.</p>
        <Link className={footerLinkClassName} to="/delete-account">
          Delete your account
        </Link>
        <LegalLinks className="contents" />
        <p>Self-hosted · MCP ready</p>
      </div>
      {showSupportEmail ? (
        <p className="mt-2">
          ChipIn is open source under the MIT license. Write to{" "}
          <a
            className="rounded-sm underline decoration-border underline-offset-4 transition-colors hover:decoration-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
            href="mailto:support@getchipin.app"
          >
            support@getchipin.app
          </a>
          .
        </p>
      ) : null}
    </footer>
  )
}
