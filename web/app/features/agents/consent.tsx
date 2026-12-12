import {
  clientHost,
  scopeAccessLines,
  UNVERIFIED_CLIENT,
} from "@chipin/core/agent-connection"
import { HandCoins } from "lucide-react"
import type { ReactNode } from "react"
import { Link } from "react-router"
import { Button, buttonVariants } from "~/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from "~/components/ui/card"
import type { AgentRequest } from "~/features/agents/consent.server"
import { cn } from "~/lib/utils"

export function AgentPage({ children }: { children: ReactNode }) {
  return (
    <main className="min-h-svh bg-background text-foreground">
      <div className="mx-auto flex min-h-svh w-full max-w-md flex-col justify-center px-4 py-12">
        <Link className="mb-8 flex items-center gap-2.5" to="/">
          <span className="flex size-8 items-center justify-center rounded-[9px] bg-primary text-primary-foreground">
            <HandCoins className="size-4" />
          </span>
          <span className="font-heading font-semibold text-[1.35rem] tracking-tight">
            ChipIn
          </span>
        </Link>

        {children}
      </div>
    </main>
  )
}

export function ConsentCard({
  actions,
  email,
  request,
}: {
  actions: ReactNode
  email?: string
  request: AgentRequest
}) {
  const host = clientHost(request.client)
  const access = scopeAccessLines(request.scopes)

  return (
    <Card>
      <CardHeader>
        <h1 className="font-heading font-semibold text-2xl tracking-tight">
          {request.client.name}
        </h1>
        <CardDescription>
          {host ? (
            <span className="block truncate font-mono text-xs">{host}</span>
          ) : null}
          <span className="mt-0.5 block text-xs">{UNVERIFIED_CLIENT}</span>
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div>
          <p className="font-medium text-sm">
            wants to use your ChipIn account
          </p>
          {access.length > 0 ? (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground text-sm">
              {access.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          ) : null}
        </div>

        {email ? (
          <p className="text-muted-foreground text-sm">Signed in as {email}</p>
        ) : null}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          {actions}
        </div>
      </CardContent>
    </Card>
  )
}

export function ConsentActions({
  allowDisabled,
  denyDisabled,
  onAllow,
  onDeny,
}: {
  allowDisabled?: boolean
  denyDisabled?: boolean
  onAllow: () => void
  onDeny: () => void
}) {
  return (
    <>
      <Button
        disabled={denyDisabled}
        onClick={onDeny}
        type="button"
        variant="outline"
      >
        Deny
      </Button>
      <Button disabled={allowDisabled} onClick={onAllow} type="button">
        Allow
      </Button>
    </>
  )
}

export function AgentNotice({ message }: { message: string }) {
  return (
    <Card>
      <CardContent className="flex flex-col items-start gap-4">
        <p className="text-muted-foreground text-sm leading-relaxed">
          {message}
        </p>
        <Link className={cn(buttonVariants({ variant: "outline" }))} to="/app">
          Go to ChipIn
        </Link>
      </CardContent>
    </Card>
  )
}
