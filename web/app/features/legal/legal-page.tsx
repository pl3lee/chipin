import { HandCoins } from "lucide-react"
import type { ReactNode } from "react"
import { Link } from "react-router"

import { LegalLinks } from "./legal-links"

export const legalUpdated = "November 29, 2026"

export const legalLinkClassName =
  "rounded-sm underline decoration-border underline-offset-4 transition-colors hover:decoration-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"

export function LegalPage({
  children,
  title,
  updated,
}: {
  children: ReactNode
  title: string
  updated: string
}) {
  return (
    <main className="min-h-svh bg-background text-foreground">
      <div className="mx-auto flex min-h-svh w-full max-w-[46rem] flex-col px-5 py-6 sm:px-8">
        <header>
          <Link className="flex items-center gap-2.5 rounded-sm" to="/">
            <span className="flex size-8 items-center justify-center rounded-[9px] bg-primary text-primary-foreground">
              <HandCoins className="size-4" />
            </span>
            <span className="font-heading font-semibold text-[1.35rem] tracking-tight">
              ChipIn
            </span>
          </Link>
        </header>

        <article className="mt-12 flex-1 sm:mt-16">
          <h1 className="text-balance font-heading font-semibold text-3xl tracking-tight sm:text-4xl">
            {title}
          </h1>
          <p className="mt-2 text-muted-foreground text-sm">
            Last updated: {updated}
          </p>
          <div className="mt-8 space-y-8 sm:mt-10 sm:space-y-9">{children}</div>
        </article>

        <footer className="mt-16 flex flex-col gap-3 border-border border-t pt-5 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-muted-foreground text-xs">
            ChipIn is open source under the MIT license. Write to{" "}
            <a
              className={legalLinkClassName}
              href="mailto:support@getchipin.app"
            >
              support@getchipin.app
            </a>
            .
          </p>
          <LegalLinks />
        </footer>
      </div>
    </main>
  )
}

export function LegalSection({
  children,
  title,
}: {
  children: ReactNode
  title: string
}) {
  return (
    <section className="space-y-3">
      <h2 className="font-heading font-semibold text-xl tracking-tight">
        {title}
      </h2>
      <div className="space-y-3 text-[0.95rem] leading-relaxed">{children}</div>
    </section>
  )
}

export function LegalList({ children }: { children: ReactNode }) {
  return (
    <ul className="list-disc space-y-1.5 pl-5 marker:text-muted-foreground">
      {children}
    </ul>
  )
}
