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
}: Props) {
  return (
    <FieldSet className={cn(className)}>
      <strong>Check your email</strong>
      <p className="text-muted-foreground text-sm">
        We sent a code to <b>{email}</b>. It expires in 10 minutes.
      </p>
      <EmailCodeInput
        readOnly={busy}
        onChange={onCodeChange}
        onComplete={onSubmitCode}
        value={code}
      />
      {resent && (
        <p className="text-muted-foreground text-sm">We sent a new code.</p>
      )}
      {error && (
        <p className="text-destructive text-sm" role="alert">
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
      <div className="flex justify-between text-sm">
        <button
          className="inline-flex min-h-11 items-center text-muted-foreground text-xs underline-offset-4 hover:text-foreground hover:underline disabled:opacity-50"
          disabled={busy || secondsLeft > 0}
          onClick={onResend}
          type="button"
        >
          {secondsLeft
            ? `Send a new code in 0:${String(secondsLeft).padStart(2, "0")}`
            : "Send a new code"}
        </button>
        <button
          className="inline-flex min-h-11 items-center text-muted-foreground text-xs underline-offset-4 hover:text-foreground hover:underline"
          disabled={busy}
          onClick={onDifferentEmail}
          type="button"
        >
          Use a different email
        </button>
      </div>
    </FieldSet>
  )
}
