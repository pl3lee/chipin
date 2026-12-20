import { formatSignInCodeCountdown } from "@chipin/core/email-sign-in"
import { useEffect, useId, useRef } from "react"
import { Button } from "~/components/ui/button"
import { FieldSet } from "~/components/ui/field"
import { cn } from "~/lib/utils"
import { EmailCodeInput } from "./email-code-input"

type Props = {
  email: string
  code: string
  onCodeChange: (value: string) => void
  onSubmitCode: (value: string) => void
  error?: string | null
  resent?: boolean
  secondsLeft: number
  busy: boolean
  submitLabel: string
  onResend: () => void
  onDifferentEmail: () => void
  className?: string
  primary?: boolean
}

export function EmailCodeStep({
  email,
  code,
  onCodeChange,
  onSubmitCode,
  error,
  resent = false,
  secondsLeft,
  busy,
  submitLabel,
  onResend,
  onDifferentEmail,
  className,
  primary = false,
}: Props) {
  const heading = useRef<HTMLHeadingElement>(null)
  const errorId = useId()
  useEffect(() => {
    if (primary) heading.current?.focus()
  }, [primary])

  return (
    <FieldSet className={cn(className)}>
      {primary ? (
        <h1
          className="font-heading font-semibold text-3xl tracking-tight"
          ref={heading}
          tabIndex={-1}
        >
          Check your email
        </h1>
      ) : (
        <strong>Check your email</strong>
      )}
      <p className="text-muted-foreground text-sm">
        We sent a code to <b className="wrap-anywhere">{email}</b>. It expires
        in 10 minutes.
      </p>
      <button
        className="min-h-11 self-start text-sm underline underline-offset-4 disabled:opacity-50"
        disabled={busy}
        onClick={onDifferentEmail}
        type="button"
      >
        Change address
      </button>
      <EmailCodeInput
        errorId={error ? errorId : undefined}
        readOnly={busy}
        onChange={onCodeChange}
        onComplete={onSubmitCode}
        value={code}
      />
      {resent && (
        <p className="text-muted-foreground text-sm" role="status">
          We sent a new code.
        </p>
      )}
      {error && (
        <p className="text-destructive text-sm" id={errorId} role="alert">
          {error}
        </p>
      )}
      <Button
        className="w-full"
        disabled={busy || code.length !== 6}
        onClick={() => onSubmitCode(code)}
        type="button"
      >
        {submitLabel}
      </Button>
      <button
        className="min-h-11 self-start text-sm underline underline-offset-4 disabled:opacity-50"
        disabled={busy || secondsLeft > 0}
        onClick={onResend}
        type="button"
      >
        {secondsLeft
          ? `Resend in ${formatSignInCodeCountdown(secondsLeft)}`
          : "Resend code"}
      </button>
    </FieldSet>
  )
}
