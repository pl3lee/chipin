import { ArrowRight, Server, ShieldCheck, Sparkles } from "lucide-react"
import type { LoaderFunctionArgs } from "react-router"
import { data, Link, redirect, useLoaderData } from "react-router"

import { AppleSignInButton } from "~/components/apple-sign-in-button"
import { BrandMark } from "~/components/brand-mark"
import { Money } from "~/components/money"
import { OpenInAppCard } from "~/components/open-in-app-card"
import { buttonVariants } from "~/components/ui/button"
import { LegalLinks } from "~/features/legal/legal-links"
import { getOptionalUser } from "~/lib/auth.server"
import { APP_STORE_ID, isInviteToken } from "~/lib/open-in-app"
import { safeReturnToPath } from "~/lib/return-to"
import { reviewSignInPath } from "~/lib/review-sign-in"
import { offersAuthProvider, readServerInfo } from "~/lib/server-info.server"
import { signInPath } from "~/lib/sign-in-links"
import { cn } from "~/lib/utils"

export const meta = () => [
  { title: "ChipIn — split costs with the people you live and travel with" },
  {
    content:
      "ChipIn is a self-hostable ledger for shared expenses, with a web app and an MCP server for agents.",
    name: "description",
  },
  { content: `app-id=${APP_STORE_ID}`, name: "apple-itunes-app" },
]

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const result = await getOptionalUser(request)

  if (result.user) {
    throw redirect("/app", { headers: result.headers })
  }

  const requestUrl = new URL(request.url)
  const serverInfo = await readServerInfo()

  return data(
    {
      appleEnabled: offersAuthProvider(serverInfo, "apple"),
      authError: signInError(requestUrl.searchParams.get("error")),
      invite: requestUrl.searchParams.get("invite"),
      reviewEnabled: offersAuthProvider(serverInfo, "review"),
      returnTo: safeReturnToPath(requestUrl.searchParams.get("return_to")),
    },
    { headers: result.headers }
  )
}

type SignInError =
  | "apple_auth_failed"
  | "google_auth_failed"
  | "signup_closed"
  | null

const signInError = (value: string | null): SignInError => {
  if (
    value === "apple_auth_failed" ||
    value === "google_auth_failed" ||
    value === "signup_closed"
  ) {
    return value
  }

  return null
}

const signInErrorMessages: Record<Exclude<SignInError, null>, string> = {
  apple_auth_failed: "Apple sign-in did not complete. Please try again.",
  google_auth_failed: "Google sign-in did not complete. Please try again.",
  signup_closed:
    "This server is invite-only. Ask someone who uses it to add you by your email, or to send you an invite link.",
}

const proofPoints = [
  {
    body: "Every feature is on for everyone. No paywall, no daily limits.",
    icon: ShieldCheck,
    title: "Nothing held back",
  },
  {
    body: "Run it on your own server. The ledger belongs to the people in it.",
    icon: Server,
    title: "Self-hostable",
  },
  {
    body: "Claude, Cursor and any MCP client can add expenses and read balances.",
    icon: Sparkles,
    title: "Agent-ready over MCP",
  },
] as const

const receiptRows = [
  { amountMinor: 61240, label: "Lisbon trip" },
  { amountMinor: 128400, label: "Maple Street" },
  { amountMinor: 9620, label: "Sunday suppers" },
]

const barcodeLines = [
  { id: "line-1", width: 3 },
  { id: "line-2", width: 7 },
  { id: "line-3", width: 2 },
  { id: "line-4", width: 9 },
  { id: "line-5", width: 4 },
  { id: "line-6", width: 6 },
  { id: "line-7", width: 2 },
  { id: "line-8", width: 8 },
  { id: "line-9", width: 5 },
  { id: "line-10", width: 3 },
  { id: "line-11", width: 7 },
]

export default function Home() {
  const { appleEnabled, authError, invite, reviewEnabled, returnTo } =
    useLoaderData<typeof loader>()
  const appInvite = isInviteToken(invite) ? invite : null

  return (
    <main className="min-h-svh bg-background text-foreground">
      <div className="mx-auto flex min-h-svh w-full max-w-6xl flex-col px-5 py-6 sm:px-8">
        <header className="flex items-center justify-between">
          <a className="flex items-center gap-2.5" href="/">
            <span className="flex size-8 items-center justify-center rounded-[9px] bg-primary text-primary-foreground">
              <BrandMark className="h-5" />
            </span>
            <span className="font-heading font-semibold text-[1.35rem] tracking-tight">
              ChipIn
            </span>
          </a>
          <p className="hidden text-muted-foreground text-sm sm:block">
            A shared ledger, kept straight.
          </p>
        </header>

        <section className="grid flex-1 items-center gap-12 py-12 lg:grid-cols-[1.05fr_0.95fr] lg:gap-16 lg:py-20">
          <div>
            <p className="font-medium text-ink-accent text-xs uppercase tracking-[0.18em]">
              Receipts, without the awkward maths
            </p>
            <h1 className="mt-4 max-w-2xl text-balance font-heading font-semibold text-[2.6rem] leading-[1.02] tracking-tight sm:text-6xl">
              Split costs with the people you live and travel with.
            </h1>
            <p className="mt-5 max-w-lg text-pretty text-lg text-muted-foreground leading-relaxed">
              Groups, expenses, payments and balances that always agree. Add it
              from the web, or let your agent do it over MCP.
            </p>

            {authError && (
              <div
                className="mt-6 rounded-lg border border-destructive/25 bg-destructive/5 px-4 py-3 text-destructive text-sm"
                role="alert"
              >
                {signInErrorMessages[authError]}
              </div>
            )}

            <div className="mt-8 flex flex-col gap-3">
              {appInvite ? <OpenInAppCard token={appInvite} /> : null}
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <a
                  className={cn(
                    buttonVariants({ className: "group", size: "lg" }),
                    "justify-between"
                  )}
                  href={signInPath("google", returnTo, invite)}
                >
                  Continue with Google
                  <ArrowRight className="transition-transform duration-150 group-hover:translate-x-0.5" />
                </a>
                <p className="text-muted-foreground text-xs leading-relaxed sm:max-w-48">
                  Sign in with Google. Placeholders can be claimed later.
                </p>
              </div>
              {appleEnabled && (
                <AppleSignInButton
                  className="self-start"
                  invite={invite}
                  returnTo={returnTo}
                />
              )}
              {reviewEnabled && (
                <Link
                  className="self-start text-muted-foreground text-xs underline-offset-4 hover:text-foreground hover:underline"
                  to={reviewSignInPath}
                >
                  App Review sign-in
                </Link>
              )}
            </div>

            <ul className="mt-12 grid gap-6 sm:grid-cols-3">
              {proofPoints.map((point) => (
                <li key={point.title}>
                  <point.icon className="size-5 text-ink-accent" />
                  <p className="mt-2.5 font-medium text-sm">{point.title}</p>
                  <p className="mt-1 text-muted-foreground text-sm leading-relaxed">
                    {point.body}
                  </p>
                </li>
              ))}
            </ul>
          </div>

          <div className="relative mx-auto w-full max-w-sm lg:max-w-md">
            <div className="absolute -inset-6 rounded-[2rem] bg-primary/5 blur-2xl" />
            <div className="-rotate-2 rounded-[12px] border border-border bg-card p-6 shadow-[0_1px_0_0_var(--border),0_28px_60px_-36px_oklch(0.22_0.01_75/0.45)] sm:p-7">
              <div className="flex items-baseline justify-between border-border border-b border-dashed pb-4 font-mono text-[10px] text-muted-foreground uppercase tracking-[0.18em]">
                <span>ChipIn shared ledger</span>
                <span>#0042</span>
              </div>

              <dl className="space-y-3 py-5 font-mono text-sm">
                {receiptRows.map((row) => (
                  <div
                    className="flex items-baseline justify-between gap-4"
                    key={row.label}
                  >
                    <dt className="truncate text-muted-foreground">
                      {row.label}
                    </dt>
                    <dd>
                      <Money
                        amountMinor={row.amountMinor}
                        currency="USD"
                        tone="muted"
                      />
                    </dd>
                  </div>
                ))}
              </dl>

              <div className="space-y-2 border-border border-y border-dashed py-4 font-mono text-sm">
                <div className="flex items-baseline justify-between gap-4">
                  <dt className="text-muted-foreground">You are owed</dt>
                  <dd>
                    <Money amountMinor={41210} currency="USD" />
                  </dd>
                </div>
                <div className="flex items-baseline justify-between gap-4">
                  <dt className="text-muted-foreground">You owe</dt>
                  <dd>
                    <Money amountMinor={-23850} currency="USD" />
                  </dd>
                </div>
              </div>

              <div className="flex items-baseline justify-between gap-4 pt-4">
                <p className="font-heading font-semibold text-lg">Net</p>
                <Money
                  amountMinor={17360}
                  className="font-heading font-semibold text-xl"
                  currency="USD"
                  signDisplay="always"
                />
              </div>

              <div className="mt-6 flex items-center justify-between">
                <div className="flex gap-1">
                  {barcodeLines.map((line) => (
                    <span
                      className="h-6 rounded-[1px] bg-foreground/15"
                      key={line.id}
                      style={{ width: line.width }}
                    />
                  ))}
                </div>
                <span className="rotate-[-6deg] rounded-sm border border-primary/40 px-2 py-0.5 font-medium text-[10px] text-primary uppercase tracking-[0.18em]">
                  Settled up
                </span>
              </div>
            </div>
          </div>
        </section>

        <footer className="flex flex-col gap-3 border-border border-t pt-5 text-muted-foreground text-xs sm:flex-row sm:items-center sm:justify-between">
          <p>ChipIn. Receipt paper for shared money.</p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <a
              className="underline-offset-4 hover:underline"
              href="/delete-account"
            >
              Delete your account
            </a>
            <LegalLinks />
            <p className="font-mono uppercase tracking-[0.16em]">
              Self-hosted · MCP ready
            </p>
          </div>
        </footer>
      </div>
    </main>
  )
}
