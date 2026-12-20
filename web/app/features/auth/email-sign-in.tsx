import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import { useFetcher } from "react-router"

import { Button } from "~/components/ui/button"
import { Field, FieldLabel, FieldSet } from "~/components/ui/field"
import { Input } from "~/components/ui/input"
import { useEmailCodeCountdown } from "./email-code-input"
import { EmailCodeStep } from "./email-code-step"

type Props = {
  invite?: string | null
  returnTo?: string
  showOr?: boolean
  codeStep: boolean
  onCodeStepChange: (active: boolean) => void
}
type Result = { intent?: string; email?: string; error?: string | null }

const subscribe = () => () => undefined
const getClientReady = () => true
const getServerReady = () => false

export function EmailSignIn({
  invite,
  returnTo,
  showOr = true,
  codeStep,
  onCodeStepChange,
}: Props) {
  const fetcher = useFetcher<Result>()
  const ready = useSyncExternalStore(subscribe, getClientReady, getServerReady)
  const [email, setEmail] = useState("")
  const [code, setCode] = useState("")
  const addressInput = useRef<HTMLInputElement>(null)
  const changingAddress = useRef(false)
  const { secondsLeft, startCountdown } = useEmailCodeCountdown()
  const [resent, setResent] = useState(false)
  const handledData = useRef<Result | undefined>(undefined)
  const startKind = useRef<"initial" | "resend">("initial")
  const busy = !ready || fetcher.state !== "idle"

  const applyResult = useCallback(
    (node: HTMLDivElement | null) => {
      if (node === null) {
        return
      }
      const result = fetcher.data
      if (!result || result.intent !== "sent" || result === handledData.current)
        return
      handledData.current = result
      setEmail(result.email ?? "")
      setCode("")
      onCodeStepChange(true)
      startCountdown()
      setResent(startKind.current === "resend")
    },
    [fetcher.data, onCodeStepChange, startCountdown]
  )

  useLayoutEffect(() => {
    if (!codeStep && changingAddress.current) {
      changingAddress.current = false
      addressInput.current?.focus()
    }
  }, [codeStep])

  const resend = () => {
    if (busy) return
    setResent(false)
    startKind.current = "resend"
    const fields = new FormData()
    fields.set("intent", "start")
    fields.set("email", email)
    fetcher.submit(fields, { method: "post", action: "/auth/email" })
  }

  const submitCode = (value: string) => {
    if (busy || value.length !== 6) return
    const fields = new FormData()
    fields.set("intent", "verify")
    fields.set("email", email)
    fields.set("code", value)
    if (invite) fields.set("invite", invite)
    if (returnTo) fields.set("returnTo", returnTo)
    fetcher.submit(fields, { method: "post", action: "/auth/email" })
  }

  return (
    <div className="mt-4 w-full max-w-xs" ref={applyResult}>
      {!codeStep && showOr && (
        <div className="relative mb-4 text-center text-muted-foreground text-xs before:absolute before:top-1/2 before:left-0 before:w-full before:border-border before:border-t">
          <span className="relative bg-background px-3">or</span>
        </div>
      )}
      {!codeStep ? (
        <fetcher.Form
          action="/auth/email"
          method="post"
          onSubmit={(event) => {
            if (busy) {
              event.preventDefault()
              return
            }
            startKind.current = "initial"
          }}
        >
          <FieldSet>
            <input name="intent" type="hidden" value="start" />
            <Field>
              <FieldLabel htmlFor="email-address">Email</FieldLabel>
              <Input
                autoComplete="email"
                defaultValue={email}
                id="email-address"
                name="email"
                placeholder="you@example.com"
                ref={addressInput}
                required
                type="email"
              />
            </Field>
            {fetcher.data?.intent === "start" && fetcher.data.error && (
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
          <EmailCodeStep
            busy={busy}
            code={code}
            email={email}
            error={fetcher.data?.error}
            onCodeChange={setCode}
            onDifferentEmail={() => {
              changingAddress.current = true
              onCodeStepChange(false)
              setCode("")
              setResent(false)
            }}
            onResend={resend}
            onSubmitCode={submitCode}
            primary
            resent={resent}
            secondsLeft={secondsLeft}
            submitLabel="Sign in"
          />
        </fetcher.Form>
      )}
    </div>
  )
}
