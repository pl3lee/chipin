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
}

export function EmailCodeInput({
  value,
  onChange,
  onComplete,
  readOnly,
}: Props) {
  const clean = (next: string) => {
    const digits = cleanSignInCode(next)
    onChange(digits)
    if (digits.length === 6 && digits !== value) onComplete(digits)
  }

  return (
    <Field>
      <FieldLabel htmlFor="email-code">Code</FieldLabel>
      <Input
        autoComplete="one-time-code"
        readOnly={readOnly}
        id="email-code"
        inputMode="numeric"
        maxLength={6}
        onChange={(event) => clean(event.target.value)}
        onPaste={(event) => {
          event.preventDefault()
          clean(event.clipboardData.getData("text"))
        }}
        value={value}
      />
    </Field>
  )
}
