import { emailSignInMessage } from "@chipin/core/email-sign-in"
import { useLocalSearchParams, useRouter } from "expo-router"
import { type ComponentRef, useRef, useState } from "react"
import type { TextInput } from "react-native"
import { Button } from "@/components/button"
import { EmailCodeStep } from "@/components/email-code-step"
import { FormFooter } from "@/components/form-footer"
import { ScreenHeader } from "@/components/header"
import { Screen } from "@/components/screen"
import { useCountdown } from "@/lib/use-countdown"
import { useSessionActions } from "@/session/provider"

const INVALID_CODE_MESSAGE = emailSignInMessage("invalid_code")

export default function EmailSignInCodeScreen() {
  const router = useRouter()
  const { email: param } = useLocalSearchParams<{ email: string }>()
  const email = Array.isArray(param) ? (param[0] ?? "") : (param ?? "")
  const actions = useSessionActions()
  const [code, setCode] = useState("")
  const currentCode = useRef(code)
  const codeInput = useRef<ComponentRef<typeof TextInput>>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const requestActive = useRef(false)
  const [busy, setBusy] = useState(false)
  const { seconds, reset } = useCountdown(60)
  const changeCode = (value: string) => {
    currentCode.current = value
    setCode(value)
    setError((message) => (message === INVALID_CODE_MESSAGE ? null : message))
  }
  const submit = async (value = code) => {
    if (requestActive.current || value.length !== 6) return
    requestActive.current = true
    setBusy(true)
    setError(null)
    try {
      await actions.signInWithEmailCode(email, value)
    } catch (caught) {
      const message =
        caught instanceof Error ? caught.message : "Sign-in failed. Try again."
      const invalidCode = message === INVALID_CODE_MESSAGE
      if (invalidCode && currentCode.current !== value) return
      setError(message)
      const input = codeInput.current
      if (invalidCode && input?.isFocused()) {
        input.setSelection(0, value.length)
      }
    } finally {
      requestActive.current = false
      setBusy(false)
    }
  }
  const resend = async () => {
    if (seconds > 0 || requestActive.current) return
    requestActive.current = true
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      await actions.sendEmailCode(email)
      changeCode("")
      reset(60)
      setNotice("We sent a new code.")
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Sign-in failed. Try again."
      )
    } finally {
      requestActive.current = false
      setBusy(false)
    }
  }
  const back = () => router.back()
  return (
    <Screen
      header={<ScreenHeader onBack={back} />}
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
        inputRef={codeInput}
        resendCountdownAsStatus
        onCodeChange={changeCode}
        onCodeSubmit={(value) => void submit(value)}
        onResend={() => void resend()}
        onDifferentEmail={back}
      />
    </Screen>
  )
}
