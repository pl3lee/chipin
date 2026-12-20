import { cleanSignInCode } from "@chipin/core/email-sign-in"
import { useEffect, useState } from "react"
import { Field, FieldLabel } from "~/components/ui/field"
import { Input } from "~/components/ui/input"

export function useEmailCodeCountdown(duration = 60) {
  const [secondsLeft, setSecondsLeft] = useState(0)
  useEffect(() => {
    if (secondsLeft <= 0) return
    const timer = window.setTimeout(() => setSecondsLeft(secondsLeft - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [secondsLeft])
  return { secondsLeft, startCountdown: () => setSecondsLeft(duration) }
}

type Props = {
  value: string
  onChange: (value: string) => void
  onComplete: (value: string) => void
  readOnly?: boolean
  errorId?: string
}

export function EmailCodeInput({
  value,
  onChange,
  onComplete,
  readOnly,
  errorId,
}: Props) {
  const clean = (next: string) => {
    const digits = cleanSignInCode(next)
    onChange(digits)
    if (digits.length === 6 && digits !== value) onComplete(digits)
  }

  return (
    <Field data-invalid={Boolean(errorId)}>
      <FieldLabel htmlFor="email-code">Code</FieldLabel>
      <Input
        aria-describedby={errorId}
        aria-invalid={Boolean(errorId)}
        autoComplete="one-time-code"
        readOnly={readOnly}
        id="email-code"
        inputMode="numeric"
        maxLength={6}
        onChange={(event) => clean(event.target.value)}
        onPaste={(event) => {
          event.preventDefault()
          if (!readOnly) clean(event.clipboardData.getData("text"))
        }}
        value={value}
      />
    </Field>
  )
}
