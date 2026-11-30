import { HandCoins, Mail, Smartphone, Trash2 } from "lucide-react"
import { Link } from "react-router"

import { buttonVariants } from "~/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/components/ui/card"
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
  "Your sessions on every device, your API keys, agent connections and recurring expenses.",
  "Groups where nobody else has joined, together with their expenses.",
] as const

const whatStays = [
  "The expenses, payments and comments you shared with other people, so their balances stay correct.",
  "You stay in those groups as Deleted user, and anyone who owes you or is owed money can still settle up.",
] as const

export default function DeleteAccountPage() {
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

        <div className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-full bg-destructive/10 text-destructive">
            <Trash2 className="size-5" />
          </span>
          <div>
            <h1 className="font-heading font-semibold text-2xl tracking-tight">
              Delete your account
            </h1>
            <p className="text-muted-foreground text-sm">
              You can delete your ChipIn account from the app, or ask us to
              delete it for you.
            </p>
          </div>
        </div>

        <Card className="mt-8">
          <CardHeader>
            <CardTitle>In the app</CardTitle>
            <CardDescription>
              Deleting needs a signed-in session, so it happens in the app
              itself.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4 text-sm">
            <div className="flex gap-3">
              <Smartphone className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <p>
                <span className="font-medium">Android and iOS:</span> open
                Settings, tap{" "}
                <span className="font-medium">Delete account</span> at the
                bottom of the profile screen, type{" "}
                <span className="font-mono">DELETE</span> and confirm.
              </p>
            </div>
            <div className="flex gap-3">
              <Trash2 className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <p>
                <span className="font-medium">Web:</span> sign in at{" "}
                <a
                  className="underline underline-offset-4"
                  href="/auth/google/start"
                >
                  getchipin.app
                </a>
                , open Settings and use{" "}
                <span className="font-medium">Delete account</span> in the
                section at the bottom of the page.
              </p>
            </div>
            <Link
              className={cn(buttonVariants({ variant: "outline" }), "w-fit")}
              to="/app/settings"
            >
              Open settings
            </Link>
          </CardContent>
        </Card>

        <Card className="mt-4">
          <CardHeader>
            <CardTitle>What is deleted and what stays</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4 text-sm">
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
                Kept, so other people's balances stay correct
              </p>
              <ul className="mt-1 flex list-disc flex-col gap-1 pl-5 text-muted-foreground">
                {whatStays.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          </CardContent>
        </Card>

        <Card className="mt-4">
          <CardHeader>
            <CardTitle>Cannot sign in?</CardTitle>
            <CardDescription>
              If you cannot sign in to delete the account yourself, ask us and
              we delete it for you.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm">
            <div className="flex gap-3">
              <Mail className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <p>
                Email{" "}
                <a
                  className="font-medium underline underline-offset-4"
                  href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent("Delete my ChipIn account")}`}
                >
                  {SUPPORT_EMAIL}
                </a>{" "}
                from the address on the account, with the subject "Delete my
                ChipIn account". We answer within seven days.
              </p>
            </div>
          </CardContent>
        </Card>

        <footer className="mt-8 flex items-center justify-between border-border border-t pt-5 text-muted-foreground text-xs">
          <p>ChipIn. Receipt paper for shared money.</p>
          <Link className="underline-offset-4 hover:underline" to="/">
            Back to ChipIn
          </Link>
        </footer>
      </div>
    </main>
  )
}
