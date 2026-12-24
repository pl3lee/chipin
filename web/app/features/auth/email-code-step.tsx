import { formatSignInCodeCountdown } from "@chipin/core/email-sign-in"
import { useLayoutEffect, useRef } from "react"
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
  useLayoutEffect(() => {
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
        error={error}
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
      <Button
        className="w-full"
        disabled={busy || code.length !== 6}
        onClick={() => onSubmitCode(code)}
        type="button"
      >
        {submitLabel}
      </Button>
      {secondsLeft > 0 ? (
        <p
          className="flex min-h-11 items-center text-muted-foreground text-sm"
          role="timer"
        >
          Resend available in {formatSignInCodeCountdown(secondsLeft)}
        </p>
      ) : (
        <button
          className="min-h-11 self-start text-sm underline underline-offset-4 disabled:opacity-50"
          disabled={busy}
          onClick={onResend}
          type="button"
        >
          Resend code
        </button>
      )}
    </FieldSet>
  )
}
