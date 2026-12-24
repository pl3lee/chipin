import type { ReactNode } from "react"

import { BrandLogo } from "~/components/brand-mark"

import { PublicFooter } from "./public-footer"

export const legalUpdated = "December 16, 2026"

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
      <div className="wrap-anywhere mx-auto flex min-h-svh w-full min-w-0 max-w-[46rem] flex-col px-5 py-6 sm:px-8">
        <header>
          <BrandLogo />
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

        <PublicFooter className="mt-16" showSupportEmail />
      </div>
    </main>
  )
}

export function LegalSection({
  children,
  id,
  title,
}: {
  children: ReactNode
  id?: string
  title: string
}) {
  return (
    <section className="scroll-mt-6 space-y-3" id={id}>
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
