import { useRouter } from "expo-router"
import { type ComponentRef, useEffect, useRef, useState } from "react"
import { type TextInput, View } from "react-native"

import { Button } from "@/components/button"
import { ErrorNotice } from "@/components/error-notice"
import { FormFooter } from "@/components/form-footer"
import { ScreenHeader } from "@/components/header"
import { useKeyboardHeight, useScrollToFocused } from "@/components/keyboard"
import { Screen } from "@/components/screen"
import { AppText } from "@/components/text"
import { TextField } from "@/components/text-field"
import { describeError } from "@/lib/errors"
import { useSessionActions } from "@/session/provider"

export default function ReviewSignInScreen() {
  const router = useRouter()
  const actions = useSessionActions()
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [emailError, setEmailError] = useState<string | null>(null)
  const [passwordError, setPasswordError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const passwordRef = useRef<ComponentRef<typeof TextInput>>(null)
  const keyboardHeight = useKeyboardHeight()
  const { releaseOnBlur, remember, revealOnFocus, scrollRef, scrollToKey } =
    useScrollToFocused(keyboardHeight)

  useEffect(() => {
    const key =
      emailError !== null
        ? "email"
        : passwordError !== null
          ? "password"
          : error !== null
            ? "password"
            : null
    if (key === null) {
      return undefined
    }
    const frame = requestAnimationFrame(() => scrollToKey(key))
    return () => cancelAnimationFrame(frame)
  }, [emailError, error, passwordError, scrollToKey])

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
    const nextEmailError = email.trim() === "" ? "Enter your email." : null
    const nextPasswordError = password === "" ? "Enter your password." : null
    setEmailError(nextEmailError)
    setPasswordError(nextPasswordError)
    if (nextEmailError !== null || nextPasswordError !== null) {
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
    <Screen
      header={<ScreenHeader onBack={goBack} title="App Review sign-in" />}
      footer={
        <FormFooter>
          <Button
            label="Sign in"
            loading={busy}
            onPress={() => void submit()}
          />
        </FormFooter>
      }
      scrollRef={scrollRef}
    >
      <AppText tone="muted" variant="small">
        Use the App Review email and password.
      </AppText>

      <View onLayout={remember("form")} style={{ gap: 14 }}>
        <View onLayout={remember("email", "form")}>
          <TextField
            autoComplete="email"
            autoFocus
            error={emailError}
            keyboardType="email-address"
            label="Email"
            onBlur={releaseOnBlur("email")}
            onChangeText={(value) => {
              setEmail(value)
              setEmailError(null)
            }}
            onFocus={revealOnFocus("email")}
            onSubmitEditing={() => passwordRef.current?.focus()}
            returnKeyType="next"
            textContentType="emailAddress"
            value={email}
          />
        </View>
        <View onLayout={remember("password", "form")}>
          <TextField
            autoCapitalize="none"
            autoComplete="current-password"
            autoCorrect={false}
            error={passwordError}
            inputRef={passwordRef}
            label="Password"
            onBlur={releaseOnBlur("password")}
            onChangeText={(value) => {
              setPassword(value)
              setPasswordError(null)
            }}
            onFocus={revealOnFocus("password")}
            onSubmitEditing={() => void submit()}
            returnKeyType="go"
            secureTextEntry
            textContentType="password"
            value={password}
          />
        </View>

        {error ? <ErrorNotice message={error} /> : null}
      </View>
    </Screen>
  )
}
