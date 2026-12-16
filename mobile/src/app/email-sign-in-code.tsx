import { useLocalSearchParams, useRouter } from "expo-router"
import { useEffect, useState } from "react"
import { View } from "react-native"
import { Button } from "@/components/button"
import { FormFooter } from "@/components/form-footer"
import { ScreenHeader } from "@/components/header"
import { Screen } from "@/components/screen"
import { AppText } from "@/components/text"
import { TextField } from "@/components/text-field"
import { TextLink } from "@/components/text-link"
import { emailCodeDigits } from "@/session/api"
import { useSessionActions } from "@/session/provider"

export default function EmailSignInCodeScreen() {
  const router = useRouter()
  const { email: param } = useLocalSearchParams<{ email: string }>()
  const email = Array.isArray(param) ? (param[0] ?? "") : (param ?? "")
  const actions = useSessionActions()
  const [code, setCode] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [seconds, setSeconds] = useState(60)
  useEffect(() => {
    if (seconds === 0) return
    const timer = setTimeout(() => setSeconds((n) => n - 1), 1000)
    return () => clearTimeout(timer)
  }, [seconds])
  const submit = async (value = code) => {
    if (busy || value.length !== 6) return
    setBusy(true)
    setError(null)
    try {
      await actions.signInWithEmailCode(email, value)
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Sign-in failed. Try again."
      )
    } finally {
      setBusy(false)
    }
  }
  const resend = async () => {
    if (seconds > 0 || busy) return
    setBusy(true)
    setError(null)
    try {
      await actions.sendEmailCode(email)
      setSeconds(60)
      setNotice("We sent a new code.")
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Sign-in failed. Try again."
      )
    } finally {
      setBusy(false)
    }
  }
  const back = () => router.back()
  return (
    <Screen
      header={<ScreenHeader onBack={back} title="Sign in with email" />}
      footer={
        <FormFooter>
          <Button
            label="Sign in"
            loading={busy}
            onPress={() => void submit()}
          />
        </FormFooter>
      }
    >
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
          maxLength={6}
          mono
          onChangeText={(value) => {
            const digits = emailCodeDigits(value)
            setCode(digits)
            setError(null)
            if (digits.length === 6) setTimeout(() => void submit(digits), 0)
          }}
          onSubmitEditing={() => void submit()}
          returnKeyType="go"
          textContentType="oneTimeCode"
          value={code}
        />
        {notice ? (
          <AppText tone="muted" variant="small">
            {notice}
          </AppText>
        ) : null}
        <TextLink disabled={seconds > 0 || busy} onPress={() => void resend()}>
          {seconds
            ? `Send a new code in 0:${String(seconds).padStart(2, "0")}`
            : "Send a new code"}
        </TextLink>
        <TextLink onPress={back}>Use a different email</TextLink>
      </View>
    </Screen>
  )
}
