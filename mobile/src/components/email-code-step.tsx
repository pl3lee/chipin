import {
  cleanSignInCode,
  formatSignInCodeCountdown,
} from "@chipin/core/email-sign-in"
import type { ComponentRef, RefObject } from "react"
import type { TextInput } from "react-native"
import { View } from "react-native"
import { AppText } from "@/components/text"
import { TextField } from "@/components/text-field"
import { TextLink } from "@/components/text-link"

export function EmailCodeStep({
  email,
  error,
  busy,
  seconds,
  notice,
  code,
  inputRef,
  resendCountdownAsStatus = false,
  onCodeChange,
  onCodeSubmit,
  onResend,
  onDifferentEmail,
}: {
  email: string
  error: string | null
  busy: boolean
  seconds: number
  notice: string | null
  code: string
  inputRef?: RefObject<ComponentRef<typeof TextInput> | null>
  resendCountdownAsStatus?: boolean
  onCodeChange: (code: string) => void
  onCodeSubmit: (code: string) => void
  onResend: () => void
  onDifferentEmail: () => void
}) {
  const resendLabel =
    seconds > 0
      ? `Send a new code in ${formatSignInCodeCountdown(seconds)}`
      : "Send a new code"

  return (
    <View style={{ gap: 14 }}>
      <View style={{ gap: 4 }}>
        <AppText accessibilityRole="header" variant="display">
          Check your email
        </AppText>
        <AppText tone="muted">
          We sent a code to {email}. It expires in 10 minutes.
        </AppText>
        <TextLink disabled={busy} onPress={onDifferentEmail} tone="accent">
          Use a different email
        </TextLink>
      </View>
      <TextField
        autoComplete="one-time-code"
        autoFocus
        error={error}
        inputRef={inputRef}
        keyboardType="number-pad"
        label="Code"
        mono
        onChangeText={(value) => {
          const digits = cleanSignInCode(value)
          onCodeChange(digits)
          if (digits.length === 6 && digits !== code) onCodeSubmit(digits)
        }}
        onSubmitEditing={() => onCodeSubmit(code)}
        returnKeyType="go"
        textContentType="oneTimeCode"
        value={code}
      />
      {resendCountdownAsStatus && seconds > 0 ? (
        <AppText tone="muted" variant="small">
          Resend available in {formatSignInCodeCountdown(seconds)}
        </AppText>
      ) : (
        <TextLink
          disabled={seconds > 0 || busy}
          onPress={onResend}
          tone={resendCountdownAsStatus ? "accent" : "muted"}
        >
          {resendLabel}
        </TextLink>
      )}
      {notice ? (
        <AppText accessibilityLiveRegion="polite" tone="muted" variant="small">
          {notice}
        </AppText>
      ) : null}
    </View>
  )
}
