import Link from "next/link";
import { ArrowRight, Bot, ChartNoAxesCombined, Check, Coins, ReceiptText, RefreshCw, Split, Wallet } from "lucide-react";
import { Logo } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar } from "@/components/ui/avatar";
import { getSession } from "@/lib/session";

const features = [
  { icon: Split, title: "Every split, handled", body: "Equal, shares, percentages, exact amounts, adjustments, or itemized by line." },
  { icon: Wallet, title: "Settle up in seconds", body: "Record a payment and the graph collapses to the fewest transfers that clear it." },
  { icon: ChartNoAxesCombined, title: "Insights that answer", body: "Where the month went, by category, group, and person — with month-over-month deltas." },
  { icon: Coins, title: "Multi-currency", body: "Each expense keeps its own currency and rate. Totals roll up in the group's currency." },
  { icon: RefreshCw, title: "Recurring expenses", body: "Rent, internet, the cleaner. They post themselves and remind the right people." },
  { icon: ReceiptText, title: "Receipts & itemizing", body: "Drop a photo on the expense, split the receipt line by line, keep the audit trail." },
];

export default async function LandingPage() {
  const session = await getSession();

  return (
    <main className="grain min-h-dvh">
      <header className="container-page flex items-center justify-between py-5">
        <Logo />
        <nav className="hidden items-center gap-6 text-[0.8125rem] text-ink-soft md:flex">
          <a href="#features" className="hover:text-ink">Features</a>
          <a href="#agents" className="hover:text-ink">For agents</a>
          <Link href="/pro" className="hover:text-ink">Pro</Link>
        </nav>
        <div className="flex items-center gap-2">
          {session ? (
            <Button asChild size="sm">
              <Link href="/dashboard">Open ChipIn <ArrowRight className="size-3.5" /></Link>
            </Button>
          ) : (
            <>
              <Button asChild variant="ghost" size="sm"><Link href="/login">Sign in</Link></Button>
              <Button asChild size="sm"><Link href="/signup">Get started</Link></Button>
            </>
          )}
        </div>
      </header>

      <section className="container-page grid items-center gap-12 pb-20 pt-10 md:grid-cols-[1.05fr_0.95fr] md:pt-16">
        <div className="animate-rise">
          <Badge tone="outline" className="mb-5 bg-card/60">Households · trips · couples · teams</Badge>
          <h1 className="display-xl text-balance">
            Split it.
            <br />
            <span className="italic text-green">Not your</span> friendships.
          </h1>
          <p className="mt-6 max-w-md text-[1.02rem] leading-relaxed text-ink-soft">
            Every expense, every payer, every awkward Venmo request — sorted. ChipIn keeps the math honest,
            the receipts attached, and the group chat out of it.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Button asChild size="lg">
              <Link href={session ? "/dashboard" : "/signup"}>
                {session ? "Go to your dashboard" : "Start splitting"} <ArrowRight className="size-4" />
              </Link>
            </Button>
            <Button asChild variant="secondary" size="lg">
              <Link href="#agents"><Bot className="size-4" /> Connect an agent</Link>
            </Button>
          </div>
          <div className="mt-8 flex items-center gap-3 text-[0.75rem] text-muted">
            <Avatar name="Maya Chen" color="#17624a" size={26} />
            <Avatar name="Jonas Weber" color="#d9553a" size={26} />
            <Avatar name="Priya Raman" color="#c98a1f" size={26} />
            <span>Built for the group that always ends up keeping a spreadsheet.</span>
          </div>
        </div>

        <div className="relative animate-pop md:pl-6">
          <div className="absolute -left-4 top-10 hidden -rotate-3 md:block">
            <div className="card-surface w-40 p-3">
              <p className="text-[0.625rem] uppercase tracking-wide text-muted">Settled</p>
              <p className="numeric font-display text-2xl text-green">$0.00</p>
              <p className="mt-1 text-[0.6875rem] text-muted">after one transfer</p>
            </div>
          </div>
          <div className="card-surface relative overflow-hidden p-5">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-[0.6875rem] uppercase tracking-[0.14em] text-muted">Group</p>
                <h2 className="font-display text-2xl">Lisbon, finally</h2>
                <p className="mt-0.5 text-[0.75rem] text-muted">5 people · 18 expenses · EUR</p>
              </div>
              <span className="text-3xl">🌊</span>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-green-soft/70 p-3">
                <p className="text-[0.6875rem] text-green-deep/70">You are owed</p>
                <p className="numeric font-display text-2xl text-green-deep">€184.20</p>
                <p className="mt-0.5 text-[0.6875rem] text-green-deep/60">from 3 people</p>
              </div>
              <div className="rounded-xl bg-coral-soft/70 p-3">
                <p className="text-[0.6875rem] text-coral/80">You owe</p>
                <p className="numeric font-display text-2xl text-coral">€42.60</p>
                <p className="mt-0.5 text-[0.6875rem] text-coral/70">to Priya</p>
              </div>
            </div>

            <div className="mt-5 space-y-2">
              {[
                { name: "Jonas Weber", detail: "Dinner at Time Out", amount: "+€36.00", color: "#d9553a" },
                { name: "Maya Chen", detail: "Tram passes", amount: "+€12.40", color: "#17624a" },
                { name: "Priya Raman", detail: "Airbnb, 3 nights", amount: "−€42.60", color: "#c98a1f" },
              ].map((row) => (
                <div key={row.name} className="flex items-center gap-3 rounded-xl border border-line/70 bg-paper/40 px-3 py-2">
                  <Avatar name={row.name} color={row.color} size={30} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[0.8125rem] font-medium">{row.name}</p>
                    <p className="truncate text-[0.6875rem] text-muted">{row.detail}</p>
                  </div>
                  <span className={`numeric text-[0.8125rem] font-semibold ${row.amount.startsWith("+") ? "text-green" : "text-coral"}`}>{row.amount}</span>
                </div>
              ))}
            </div>

            <div className="mt-4 flex items-center justify-between rounded-xl border border-dashed border-green/30 bg-green-soft/40 px-3 py-2.5">
              <div className="flex items-center gap-2 text-[0.75rem] text-green-deep">
                <Check className="size-3.5" />
                <span>3 transfers collapse into 2</span>
              </div>
              <span className="text-[0.6875rem] font-semibold uppercase tracking-wide text-green-deep">Simplified</span>
            </div>
          </div>
          <div className="absolute -bottom-6 -right-2 hidden rotate-2 md:block">
            <div className="card-surface w-44 p-3">
              <p className="text-[0.625rem] uppercase tracking-wide text-muted">This month</p>
              <div className="mt-2 flex items-end gap-1">
                {[28, 44, 32, 58, 70, 44, 62].map((h, i) => (
                  <span key={i} className="w-4 rounded-t bg-green/80" style={{ height: `${h}px` }} />
                ))}
              </div>
              <p className="mt-2 text-[0.6875rem] text-muted">12% less than June</p>
            </div>
          </div>
        </div>
      </section>

      <section id="features" className="border-y border-line bg-card/40 py-20">
        <div className="container-page">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-[0.6875rem] uppercase tracking-[0.16em] text-muted">The whole product</p>
              <h2 className="display-lg mt-2">Not a lite version.</h2>
            </div>
            <p className="max-w-sm text-[0.875rem] leading-relaxed text-muted">
              Everything in the Pro tier ships here: charts, budgets, recurring bills, multi-currency,
              receipts, exports, reminders. No paywalled arithmetic.
            </p>
          </div>
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {features.map((feature) => (
              <div key={feature.title} className="card-surface group p-5 transition-transform hover:-translate-y-0.5">
                <feature.icon className="size-5 text-green" strokeWidth={1.75} />
                <h3 className="mt-4 text-[0.95rem] font-semibold">{feature.title}</h3>
                <p className="mt-1.5 text-[0.8125rem] leading-relaxed text-muted">{feature.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="agents" className="container-page grid gap-10 py-20 md:grid-cols-2 md:items-center">
        <div>
          <Badge tone="green" className="mb-4">New surface</Badge>
          <h2 className="display-lg text-balance">Your agent can do the bookkeeping.</h2>
          <p className="mt-4 max-w-md text-[0.95rem] leading-relaxed text-ink-soft">
            ChipIn speaks <span className="font-semibold">MCP</span> and implements{" "}
            <span className="font-semibold">auth.md</span>. Register, show the human a six-digit code, and
            your agent is reading balances and filing expenses in one round trip.
          </p>
          <ul className="mt-6 space-y-2 text-[0.875rem] text-ink-soft">
            {[
              "Device-code style claim — no API keys pasted into configs.",
              "Read-only until a human confirms the code.",
              "Scoped tokens, 1-hour expiry, revocation from settings.",
            ].map((item) => (
              <li key={item} className="flex items-start gap-2">
                <Check className="mt-0.5 size-4 shrink-0 text-green" />
                {item}
              </li>
            ))}
          </ul>
        </div>
        <div className="overflow-hidden rounded-2xl border border-ink/10 bg-ink text-paper shadow-[var(--shadow-pop)]">
          <div className="flex items-center gap-1.5 border-b border-white/10 px-4 py-3">
            <span className="size-2.5 rounded-full bg-coral" />
            <span className="size-2.5 rounded-full bg-amber" />
            <span className="size-2.5 rounded-full bg-green-soft" />
            <span className="ml-2 text-[0.6875rem] text-paper/50">agent setup</span>
          </div>
          <pre className="overflow-x-auto p-5 text-[0.75rem] leading-relaxed text-paper/85">
            <code>{`$ curl https://chipin.billylee.me/auth.md

  ChipIn supports agentic registration.
  Register, show the user a code, poll for the claim.

$ claude mcp add chipin --transport http \\
    https://chipin.billylee.me/mcp

  → Open https://chipin.billylee.me/agent/claim
    Enter code: 418 902

  ✓ claimed as maya@example.com
  ✓ scopes: chipin.read chipin.write
  ✓ connected. 14 tools available.`}</code>
          </pre>
        </div>
      </section>

      <section className="border-t border-line bg-green-soft/30 py-16">
        <div className="container-page flex flex-col items-start justify-between gap-6 md:flex-row md:items-center">
          <div>
            <h2 className="display-lg">Start with one dinner.</h2>
            <p className="mt-2 text-[0.9rem] text-ink-soft">Free forever for the basics. Pro when the group gets serious.</p>
          </div>
          <div className="flex gap-3">
            <Button asChild size="lg"><Link href="/signup">Create an account <ArrowRight className="size-4" /></Link></Button>
            <Button asChild variant="secondary" size="lg"><Link href="/pro">See Pro</Link></Button>
          </div>
        </div>
      </section>

      <footer className="container-page flex flex-wrap items-center justify-between gap-4 py-8 text-[0.75rem] text-muted">
        <Logo />
        <div className="flex gap-5">
          <Link href="/auth.md" className="hover:text-ink">auth.md</Link>
          <a href="/.well-known/oauth-protected-resource" className="hover:text-ink">API metadata</a>
          <span>© {new Date().getFullYear()} ChipIn</span>
        </div>
      </footer>
    </main>
  );
}
