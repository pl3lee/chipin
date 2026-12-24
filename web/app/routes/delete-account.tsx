import { Mail, Monitor, Smartphone, Trash2 } from "lucide-react"
import type { LoaderFunctionArgs } from "react-router"
import { data, Link, useLoaderData } from "react-router"

import { BrandLogo } from "~/components/brand-mark"
import { buttonVariants } from "~/components/ui/button"
import { getOptionalUser } from "~/lib/auth.server"
import { cn } from "~/lib/utils"

export const SUPPORT_EMAIL = "support@getchipin.app"

export const meta = () => [
  { title: "Delete your ChipIn account" },
  {
    content:
      "How to delete your ChipIn account in the app, and what happens to the expenses you shared with other people.",
    name: "description",
  },
]

const whatIsRemoved = [
  "Your name, email address and photo.",
  "Your sessions on every device, your connected agents and recurring expenses.",
  "Groups nobody else ever shared, together with their expenses.",
] as const

const whatStays = [
  "The expenses, payments and comments you shared with other people, so their balances stay correct.",
  "You stay in those groups as Deleted user, and anyone who owes you or is owed money can still settle up.",
] as const

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { headers, user } = await getOptionalUser(request)

  return data({ signedIn: user !== null }, { headers })
}

export default function DeleteAccountPage() {
  const { signedIn } = useLoaderData<typeof loader>()
  return (
    <main className="min-h-svh bg-background text-foreground">
      <div className="wrap-anywhere mx-auto flex min-h-svh w-full min-w-0 max-w-2xl flex-col px-4 py-6 sm:px-8">
        <BrandLogo className="mb-10 sm:mb-12" />

        <div className="flex items-start gap-2 sm:items-center sm:gap-3">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-destructive/10 text-destructive sm:size-10">
            <Trash2 className="size-5" />
          </span>
          <div className="min-w-0">
            <h1 className="wrap-normal font-heading font-semibold text-xl tracking-tight sm:text-2xl">
              Delete your account
            </h1>
            <p className="text-muted-foreground text-sm">
              You can delete your ChipIn account from the app, or ask us to
              delete it for you.
            </p>
          </div>
        </div>

        <div className="mt-8 rounded-[10px] border border-border bg-card text-sm shadow-[0_1px_0_0_var(--border)]">
          <section className="space-y-4 px-3 py-5 sm:px-6">
            <h2 className="font-heading font-semibold text-lg tracking-tight">
              In the app
            </h2>
            <p className="text-muted-foreground">
              Deleting needs a signed-in session, so it happens in the app
              itself.
            </p>
            <div className="flex flex-col gap-1">
              <p className="flex items-center gap-2 font-medium">
                <Smartphone className="size-4 shrink-0 text-muted-foreground" />
                Android and iOS
              </p>
              <p className="text-muted-foreground leading-relaxed">
                Open Settings, then Danger zone, then tap{" "}
                <span className="font-medium text-foreground">
                  Delete account
                </span>
                , type <span className="font-mono text-foreground">DELETE</span>{" "}
                and confirm.
              </p>
            </div>
            <div className="flex flex-col gap-1">
              <p className="flex items-center gap-2 font-medium">
                <Monitor className="size-4 shrink-0 text-muted-foreground" />
                Web
              </p>
              <p className="text-muted-foreground leading-relaxed">
                Sign in at getchipin.app, open Settings and use{" "}
                <span className="font-medium text-foreground">
                  Delete account
                </span>{" "}
                in the section at the bottom of the page.
              </p>
            </div>
            <Link
              className={cn(
                buttonVariants({ variant: "outline" }),
                "h-auto min-h-11 w-fit max-w-full whitespace-normal px-3 py-2 text-left sm:px-4"
              )}
              to={signedIn ? "/app/settings" : "/"}
            >
              <span className="min-w-0">
                {signedIn ? "Open settings" : "Sign in to open Settings"}
              </span>
            </Link>
          </section>

          <section className="space-y-4 border-border border-t px-3 py-5 sm:px-6">
            <h2 className="font-heading font-semibold text-lg tracking-tight">
              What is deleted and what stays
            </h2>
            <div>
              <p className="font-medium">Deleted</p>
              <ul className="mt-1 flex list-disc flex-col gap-1 pl-5 text-muted-foreground">
                {whatIsRemoved.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
            <div>
              <p className="font-medium">
                Kept, so other people&apos;s balances stay correct
              </p>
              <ul className="mt-1 flex list-disc flex-col gap-1 pl-5 text-muted-foreground">
                {whatStays.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          </section>

          <section className="space-y-3 border-border border-t px-3 py-5 sm:px-6">
            <h2 className="font-heading font-semibold text-lg tracking-tight">
              Cannot sign in?
            </h2>
            <p className="text-muted-foreground">
              If you cannot sign in to delete the account yourself, ask us and
              we delete it for you.
            </p>
            <div className="flex gap-2">
              <Mail className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <p className="min-w-0 leading-relaxed">
                Email{" "}
                <a
                  className="rounded-sm font-medium underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
                  href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent("Delete my ChipIn account")}`}
                >
                  {SUPPORT_EMAIL}
                </a>{" "}
                from the address on the account, with the subject &quot;Delete
                my ChipIn account&quot;. We answer within seven days.
              </p>
            </div>
          </section>
        </div>
      </div>
    </main>
  )
}
