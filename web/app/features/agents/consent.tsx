import {
  clientHost,
  scopeAccessLines,
  UNVERIFIED_CLIENT,
} from "@chipin/core/agent-connection"
import type { ReactNode } from "react"
import { Link } from "react-router"
import { BrandLogo } from "~/components/brand-mark"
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
      <div className="mx-auto flex min-h-svh w-full max-w-md flex-col justify-start px-4 py-10 sm:justify-center sm:py-12">
        <BrandLogo className="mb-8" />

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
          {request.client.name} wants to use your ChipIn account
        </h1>
        <CardDescription>
          {host ? (
            <span className="block truncate text-muted-foreground text-xs">
              {host}
            </span>
          ) : null}
          <span className="mt-0.5 block text-xs">{UNVERIFIED_CLIENT}</span>
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div>
          {access.length > 0 ? (
            <>
              <p className="text-muted-foreground text-xs">It can then</p>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground text-sm">
                {access.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </>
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
        <h1 className="font-heading font-semibold text-2xl tracking-tight">
          Agent sign-in
        </h1>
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
