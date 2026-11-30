import { HandCoins, ShieldCheck } from "lucide-react"
import { Link } from "react-router"

import { buttonVariants } from "~/components/ui/button"
import { cn } from "~/lib/utils"

// ACCOUNT_DELETED_TITLE is the sentence both clients show once the account is
// gone: the web app lands on this page, the app shows it above sign-in.
export const ACCOUNT_DELETED_TITLE = "Your account was deleted."

export const meta = () => [
  { title: "Your ChipIn account was deleted" },
  {
    content:
      "Your ChipIn account is deleted. The expenses you shared stay with the people you shared them with.",
    name: "description",
  },
]

export default function AccountDeletedPage() {
  return (
    <main className="min-h-svh bg-background text-foreground">
      <div className="mx-auto flex min-h-svh w-full max-w-2xl flex-col justify-center px-5 py-12 sm:px-8">
        <Link className="mb-8 flex items-center gap-2.5" to="/">
          <span className="flex size-8 items-center justify-center rounded-[9px] bg-primary text-primary-foreground">
            <HandCoins className="size-4" />
          </span>
          <span className="font-heading font-semibold text-[1.35rem] tracking-tight">
            ChipIn
          </span>
        </Link>

        <h1 className="text-balance font-heading font-semibold text-3xl tracking-tight">
          {ACCOUNT_DELETED_TITLE}
        </h1>
        <p className="mt-4 max-w-lg text-pretty text-muted-foreground leading-relaxed">
          Your name, email address and photo are gone, and you are signed out on
          every device. You can sign up again with the same Google account and
          start fresh.
        </p>

        <div className="mt-6 flex gap-3 rounded-lg border border-border bg-card px-4 py-3 text-sm">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <p className="text-muted-foreground">
            The expenses, payments and comments you shared stay with the people
            you shared them with, as{" "}
            <span className="font-medium text-foreground">Deleted user</span>,
            so their balances are still correct.
          </p>
        </div>

        <div className="mt-8">
          <Link className={cn(buttonVariants({ size: "lg" }), "group")} to="/">
            Back to ChipIn
          </Link>
        </div>
      </div>
    </main>
  )
}
