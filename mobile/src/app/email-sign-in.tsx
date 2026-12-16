import { useRouter } from "expo-router"
import { useState } from "react"
import { View } from "react-native"
import { Button } from "@/components/button"
import { FormFooter } from "@/components/form-footer"
import { ScreenHeader } from "@/components/header"
import { Screen } from "@/components/screen"
import { TextField } from "@/components/text-field"
import { useSessionActions } from "@/session/provider"

export default function EmailSignInScreen() {
  const router = useRouter()
  const actions = useSessionActions()
  const [email, setEmail] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const send = async () => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await actions.sendEmailCode(email.trim())
      router.push({
        pathname: "/email-sign-in-code",
        params: { email: email.trim() },
      })
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Sign-in failed. Try again."
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <Screen
      header={
        <ScreenHeader onBack={() => router.back()} title="Sign in with email" />
      }
      footer={
        <FormFooter>
          <Button
            label="Email me a code"
            loading={busy}
            onPress={() => void send()}
          />
        </FormFooter>
      }
    >
      <View>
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
      </View>
    </Screen>
  )
}
