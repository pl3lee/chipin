import { useRouter } from "expo-router"
import { type ComponentRef, useRef, useState } from "react"
import { type TextInput, View } from "react-native"

import { Button } from "@/components/button"
import { ErrorNotice } from "@/components/error-notice"
import { ScreenHeader } from "@/components/header"
import { Screen } from "@/components/screen"
import { AppText } from "@/components/text"
import { TextField } from "@/components/text-field"
import { describeError } from "@/lib/errors"
import { serverHost } from "@/lib/server-url"
import { useSessionActions } from "@/session/provider"
import { useSession } from "@/session/use-session"

export default function ReviewSignInScreen() {
  const router = useRouter()
  const session = useSession()
  const actions = useSessionActions()
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const passwordRef = useRef<ComponentRef<typeof TextInput>>(null)
  const origin = session.origin ?? ""

  const goBack = () => {
    if (router.canGoBack()) {
      router.back()
      return
    }
    router.replace("/sign-in")
  }

  const submit = async () => {
    if (busy) {
      return
    }
    if (email.trim() === "" || password === "") {
      setError("Enter the email and password.")
      return
    }

    setError(null)
    setBusy(true)
    try {
      await actions.signInWithReview(email.trim(), password)
    } catch (caught) {
      setError(describeError(caught, "Sign-in failed. Try again."))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Screen>
      <View style={{ gap: 20 }}>
        <ScreenHeader onBack={goBack} title="App Review sign-in" />

        <AppText tone="muted" variant="small">
          This server has a review account for App Review. Sign in with the
          email and password from App Review Information for{" "}
          {serverHost(origin)}.
        </AppText>

        <View style={{ gap: 16 }}>
          <TextField
            autoComplete="email"
            autoFocus
            keyboardType="email-address"
            label="Email"
            textContentType="emailAddress"
            onChangeText={setEmail}
            onSubmitEditing={() => passwordRef.current?.focus()}
            returnKeyType="next"
            value={email}
          />
          <TextField
            autoCapitalize="none"
            autoComplete="current-password"
            autoCorrect={false}
            inputRef={passwordRef}
            label="Password"
            onChangeText={setPassword}
            onSubmitEditing={() => void submit()}
            returnKeyType="go"
            secureTextEntry
            textContentType="password"
            value={password}
          />

          {error ? <ErrorNotice message={error} /> : null}

          <Button
            label="Sign in"
            loading={busy}
            onPress={() => void submit()}
          />
        </View>
      </View>
    </Screen>
  )
}
