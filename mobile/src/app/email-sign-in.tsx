import { useRouter } from "expo-router"
import { useRef, useState } from "react"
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
  const requestActive = useRef(false)
  const [busy, setBusy] = useState(false)
  const send = async () => {
    if (requestActive.current) return
    const address = email.trim()
    requestActive.current = true
    setBusy(true)
    setError(null)
    try {
      await actions.sendEmailCode(address)
      router.push({
        pathname: "/email-sign-in-code",
        params: { email: address },
      })
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Sign-in failed. Try again."
      )
    } finally {
      requestActive.current = false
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
      </View>
    </Screen>
  )
}
