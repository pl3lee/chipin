import { cleanSignInCode } from "@chipin/core/email-sign-in"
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
  onCodeChange: (code: string) => void
  onCodeSubmit: (code: string) => void
  onResend: () => void
  onDifferentEmail: () => void
}) {
  return (
    <View style={{ gap: 14 }}>
      <AppText variant="heading">Check your email</AppText>
      <AppText tone="muted">
        We sent a code to {email}. It expires in 10 minutes.
      </AppText>
      <TextField
        autoComplete="one-time-code"
        autoFocus
        error={error}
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
      {notice ? (
        <AppText tone="muted" variant="small">
          {notice}
        </AppText>
      ) : null}
      <TextLink disabled={seconds > 0 || busy} onPress={onResend}>
        {seconds
          ? `Send a new code in 0:${String(seconds).padStart(2, "0")}`
          : "Send a new code"}
      </TextLink>
      <TextLink disabled={busy} onPress={onDifferentEmail}>
        Use a different email
      </TextLink>
    </View>
  )
}
