import { useEffect, useRef, useState } from "react"
import { useFetcher } from "react-router"

import { Button } from "~/components/ui/button"
import { Field, FieldLabel, FieldSet } from "~/components/ui/field"
import { Input } from "~/components/ui/input"
import { cleanSignInCode, isNewEmailStartResult } from "~/lib/email-sign-in"

type Props = { invite?: string | null; returnTo?: string }
type Result = { intent?: string; email?: string; error?: string | null }

export function EmailSignIn({ invite, returnTo }: Props) {
  const fetcher = useFetcher<Result>()
  const [email, setEmail] = useState("")
  const [code, setCode] = useState("")
  const [step, setStep] = useState<"email" | "code">("email")
  const [secondsLeft, setSecondsLeft] = useState(0)
  const [resent, setResent] = useState(false)
  const handledData = useRef<Result | undefined>(undefined)
  const startKind = useRef<"initial" | "resend">("initial")
  const busy = fetcher.state !== "idle"

  useEffect(() => {
    const result = fetcher.data
    if (!isNewEmailStartResult(result, handledData.current) || !result) return
    handledData.current = result
    if (result.intent !== "sent") return
    setEmail(result.email ?? "")
    setCode("")
    setStep("code")
    setSecondsLeft(60)
    setResent(startKind.current === "resend")
  }, [fetcher.data])

  useEffect(() => {
    if (secondsLeft <= 0) return
    const timer = window.setTimeout(() => setSecondsLeft(secondsLeft - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [secondsLeft])

  const start = (kind: "initial" | "resend" = "initial") => {
    startKind.current = kind
    const fields = new FormData()
    fields.set("intent", "start")
    fields.set("email", email)
    fetcher.submit(fields, { method: "post", action: "/auth/email" })
  }

  const submitCode = (value: string) => {
    const fields = new FormData()
    fields.set("intent", "verify")
    fields.set("email", email)
    fields.set("code", value)
    if (invite) fields.set("invite", invite)
    if (returnTo) fields.set("returnTo", returnTo)
    fetcher.submit(fields, { method: "post", action: "/auth/email" })
  }

  return (
    <div className="mt-4 w-full max-w-xs">
      <div className="relative mb-4 text-center text-muted-foreground text-xs before:absolute before:top-1/2 before:left-0 before:w-full before:border-border before:border-t">
        <span className="relative bg-background px-3">or</span>
      </div>
      {step === "email" ? (
        <fetcher.Form
          action="/auth/email"
          method="post"
          onSubmit={(event) => {
            event.preventDefault()
            start()
          }}
        >
          <FieldSet>
            <input name="intent" type="hidden" value="start" />
            <Field>
              <FieldLabel htmlFor="email-address">Email</FieldLabel>
              <Input
                autoComplete="email"
                id="email-address"
                name="email"
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@example.com"
                required
                type="email"
                value={email}
              />
            </Field>
            {fetcher.data?.error && (
              <p className="text-destructive text-sm" role="alert">
                {fetcher.data.error}
              </p>
            )}
            <Button
              className="w-full"
              disabled={busy}
              type="submit"
              variant="outline"
            >
              Email me a code
            </Button>
          </FieldSet>
        </fetcher.Form>
      ) : (
        <fetcher.Form
          action="/auth/email"
          method="post"
          onSubmit={(event) => {
            event.preventDefault()
            submitCode(code)
          }}
        >
          <FieldSet>
            <strong>Check your email</strong>
            <p className="text-muted-foreground text-sm">
              We sent a code to <b>{email}</b>. It expires in 10 minutes.
            </p>
            <Field>
              <FieldLabel htmlFor="email-code">Code</FieldLabel>
              <Input
                autoComplete="one-time-code"
                id="email-code"
                inputMode="numeric"
                maxLength={6}
                onChange={(event) => {
                  const value = cleanSignInCode(event.target.value)
                  setCode(value)
                  if (value.length === 6) submitCode(value)
                }}
                onPaste={(event) => {
                  event.preventDefault()
                  const value = cleanSignInCode(
                    event.clipboardData.getData("text")
                  )
                  setCode(value)
                  if (value.length === 6) submitCode(value)
                }}
                value={code}
              />
            </Field>
            {resent && (
              <p className="text-muted-foreground text-sm">
                We sent a new code.
              </p>
            )}
            {fetcher.data?.error && (
              <p className="text-destructive text-sm" role="alert">
                {fetcher.data.error}
              </p>
            )}
            <Button
              className="w-full"
              disabled={busy || code.length !== 6}
              type="submit"
            >
              Sign in
            </Button>
            <div className="flex justify-between text-sm">
              <button
                className="inline-flex min-h-11 items-center text-muted-foreground text-xs underline-offset-4 hover:text-foreground hover:underline disabled:opacity-50"
                disabled={busy || secondsLeft > 0}
                onClick={() => start("resend")}
                type="button"
              >
                {secondsLeft
                  ? `Send a new code in 0:${String(secondsLeft).padStart(2, "0")}`
                  : "Send a new code"}
              </button>
              <button
                className="inline-flex min-h-11 items-center text-muted-foreground text-xs underline-offset-4 hover:text-foreground hover:underline"
                onClick={() => {
                  setStep("email")
                  setCode("")
                  setResent(false)
                }}
                type="button"
              >
                Use a different email
              </button>
            </div>
          </FieldSet>
        </fetcher.Form>
      )}
    </div>
  )
}
