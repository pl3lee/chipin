import { useLocalSearchParams, useRouter } from "expo-router"
import { useState } from "react"
import { Button } from "@/components/button"
import { EmailCodeStep } from "@/components/email-code-step"
import { FormFooter } from "@/components/form-footer"
import { ScreenHeader } from "@/components/header"
import { Screen } from "@/components/screen"
import { useCountdown } from "@/lib/use-countdown"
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
  const { seconds, reset } = useCountdown(60)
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
      reset(60)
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
            onPress={() => void submit(code)}
          />
        </FormFooter>
      }
    >
      <EmailCodeStep
        email={email}
        error={error}
        busy={busy}
        seconds={seconds}
        notice={notice}
        code={code}
        onCodeChange={setCode}
        onCodeSubmit={(value) => void submit(value)}
        onResend={() => void resend()}
        onDifferentEmail={back}
      />
    </Screen>
  )
}
