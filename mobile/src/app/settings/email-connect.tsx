import { useQueryClient } from "@tanstack/react-query"
import { useRouter } from "expo-router"
import { useState } from "react"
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
import { emailErrorMessage } from "@/lib/email-sign-in"
import { errorKey } from "@/lib/sign-in-methods"
import { useCountdown } from "@/lib/use-countdown"

export default function EmailConnectScreen() {
  const router = useRouter()
  const queryClient = useQueryClient()
  const start = usePostV1MeSignInMethodsEmailStart()
  const verify = usePostV1MeSignInMethodsEmailVerify()
  const [email, setEmail] = useState("")
  const [sent, setSent] = useState(false)
  const { seconds, reset } = useCountdown(0)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const run = async (
    action: (value?: string) => Promise<unknown>,
    value?: string
  ) => {
    setBusy(true)
    setError(null)
    try {
      await action(value)
      return true
    } catch (caught) {
      const key = errorKey(caught) ?? ""
      setError(emailErrorMessage(key))
      return false
    } finally {
      setBusy(false)
    }
  }
  const send = async () => {
    if (await run(() => start.mutateAsync({ data: { email: email.trim() } }))) {
      setSent(true)
      reset(60)
    }
  }
  const connect = async (value?: string) => {
    if (
      !(await run(() =>
        verify.mutateAsync({ data: { email: email.trim(), code: value ?? "" } })
      ))
    ) {
      const key = errorKey(verify.error) ?? ""
      if (key === "already_connected") {
        await queryClient.invalidateQueries()
        router.back()
      }
      return
    }
    await queryClient.invalidateQueries()
    router.replace({
      pathname: "/settings/sign-in-methods",
      params: { email_connected: "1" },
    })
  }
  return (
    <Screen
      header={
        <ScreenHeader onBack={() => router.back()} title="Connect email" />
      }
      footer={
        <FormFooter>
          <Button
            label={sent ? "Connect" : "Send code"}
            loading={busy}
            onPress={() => void (sent ? connect() : send())}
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
            notice={null}
            onCodeSubmit={(value) => void connect(value)}
            onResend={() => void send()}
            onDifferentEmail={() => {
              setSent(false)
              setError(null)
            }}
          />
        ) : (
          <TextField
            autoComplete="email"
            autoFocus
            error={error}
            keyboardType="email-address"
            label="Email"
            onChangeText={setEmail}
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
