import { emailSignInMessage } from "@chipin/core/email-sign-in"
import { useQueryClient } from "@tanstack/react-query"
import { useRouter } from "expo-router"
import { useRef, useState } from "react"
import { View } from "react-native"
import { Button } from "@/components/button"
import { EmailCodeStep } from "@/components/email-code-step"
import { FormFooter } from "@/components/form-footer"
import { ScreenHeader } from "@/components/header"
import { Screen } from "@/components/screen"
import { TextField } from "@/components/text-field"
import {
  usePostV1MeSignInMethodsEmailStart,
  usePostV1MeSignInMethodsEmailVerify,
} from "@/generated/api/client"
import { errorKey } from "@/lib/sign-in-methods"
import { useCountdown } from "@/lib/use-countdown"

export default function EmailConnectScreen() {
  const router = useRouter()
  const queryClient = useQueryClient()
  const start = usePostV1MeSignInMethodsEmailStart()
  const verify = usePostV1MeSignInMethodsEmailVerify()
  const [email, setEmail] = useState("")
  const [code, setCode] = useState("")
  const [sent, setSent] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const { seconds, reset } = useCountdown(0)
  const [error, setError] = useState<string | null>(null)
  const requestActive = useRef(false)
  const [busy, setBusy] = useState(false)
  const run = async (action: () => Promise<void>) => {
    if (requestActive.current) return
    requestActive.current = true
    setBusy(true)
    setError(null)
    try {
      await action()
    } catch (caught) {
      const key = errorKey(caught)
      if (key === "already_connected") {
        await queryClient.invalidateQueries()
        router.back()
      } else {
        setError(emailSignInMessage(key))
      }
    } finally {
      requestActive.current = false
      setBusy(false)
    }
  }
  const send = (isResend = false) => {
    if (isResend && seconds > 0) return
    return run(async () => {
      setNotice(null)
      await start.mutateAsync({ data: { email: email.trim() } })
      setSent(true)
      setCode("")
      setNotice(isResend ? "We sent a new code." : null)
      reset(60)
    })
  }
  const connect = (value = code) => {
    if (value.length !== 6) return
    return run(async () => {
      await verify.mutateAsync({ data: { email: email.trim(), code: value } })
      await queryClient.invalidateQueries()
      router.replace({
        pathname: "/settings/sign-in-methods",
        params: { email_connected: "1" },
      })
    })
  }
  return (
    <Screen
      header={
        <ScreenHeader
          onBack={() => router.back()}
          title={sent ? undefined : "Connect email"}
        />
      }
      footer={
        <FormFooter>
          <Button
            label={sent ? "Connect" : "Send code"}
            loading={busy}
            onPress={() => void (sent ? connect(code) : send())}
          />
        </FormFooter>
      }
    >
      <View style={{ gap: 14 }}>
        {sent ? (
          <EmailCodeStep
            email={email.trim()}
            error={error}
            busy={busy}
            seconds={seconds}
            notice={notice}
            code={code}
            onCodeChange={setCode}
            onCodeSubmit={(value) => void connect(value)}
            onResend={() => void send(true)}
            onDifferentEmail={() => {
              setSent(false)
              setCode("")
              setNotice(null)
              setError(null)
            }}
          />
        ) : (
          <TextField
            autoComplete="email"
            autoFocus
            editable={!busy}
            error={error}
            keyboardType="email-address"
            label="Email"
            onChangeText={(value) => {
              setEmail(value)
              setError(null)
            }}
            onSubmitEditing={() => void send()}
            placeholder="you@example.com"
            returnKeyType="go"
            textContentType="emailAddress"
            value={email}
          />
        )}
      </View>
    </Screen>
  )
}
