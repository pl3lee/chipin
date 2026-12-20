import { emailSignInMessage } from "@chipin/core/email-sign-in"
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router"
import { type ComponentRef, useCallback, useRef, useState } from "react"
import type { TextInput } from "react-native"
import { Button } from "@/components/button"
import { EmailCodeStep } from "@/components/email-code-step"
import { FormFooter } from "@/components/form-footer"
import { ScreenHeader } from "@/components/header"
import { Screen } from "@/components/screen"
import { useCountdown } from "@/lib/use-countdown"
import { useSessionActions } from "@/session/provider"

const CODE_LENGTH = 6
const INVALID_CODE_MESSAGE = emailSignInMessage("invalid_code")

export default function EmailSignInCodeScreen() {
  const router = useRouter()
  const { email: param } = useLocalSearchParams<{ email: string }>()
  const email = Array.isArray(param) ? (param[0] ?? "") : (param ?? "")
  const actions = useSessionActions()
  const [code, setCode] = useState("")
  const draft = useRef({ code })
  const activeVisit = useRef<symbol | null>(null)
  const codeInput = useRef<ComponentRef<typeof TextInput>>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const requestActive = useRef(false)
  const [busy, setBusy] = useState(false)
  const { seconds, reset } = useCountdown(60)
  useFocusEffect(
    useCallback(() => {
      activeVisit.current = Symbol()
      return () => {
        activeVisit.current = null
      }
    }, [])
  )

  const changeCode = (value: string) => {
    if (draft.current.code === value) return
    draft.current = { code: value }
    setCode(value)
    setError((message) => (message === INVALID_CODE_MESSAGE ? null : message))
  }
  const submit = async (value = code) => {
    const visit = activeVisit.current
    const submittedDraft = draft.current
    if (
      visit === null ||
      requestActive.current ||
      value.length !== CODE_LENGTH ||
      value !== submittedDraft.code
    ) {
      return
    }
    requestActive.current = true
    setBusy(true)
    setError(null)
    try {
      await actions.signInWithEmailCode(email, value)
    } catch (caught) {
      if (activeVisit.current !== visit || draft.current !== submittedDraft) {
        return
      }
      const message =
        caught instanceof Error ? caught.message : "Sign-in failed. Try again."
      setError(message)
      const input = codeInput.current
      if (message === INVALID_CODE_MESSAGE && input) {
        if (!input.isFocused()) input.focus()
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
            disabled={code.length !== CODE_LENGTH}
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
