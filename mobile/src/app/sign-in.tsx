import { Ionicons } from "@expo/vector-icons"
import { useRouter } from "expo-router"
import { useState } from "react"
import { Alert, Pressable, View } from "react-native"

import {
  AppleSignInButton,
  useAppleSignInAvailable,
} from "@/components/apple-sign-in-button"
import { Button } from "@/components/button"
import { ErrorNotice } from "@/components/error-notice"
import { Screen } from "@/components/screen"
import { AppText } from "@/components/text"
import { describeError } from "@/lib/errors"
import { changeServerConfirmation } from "@/lib/onboarding"
import { serverHost } from "@/lib/server-url"
import { useSessionActions } from "@/session/provider"
import { useSession } from "@/session/use-session"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

export default function SignInScreen() {
  const router = useRouter()
  const session = useSession()
  const actions = useSessionActions()
  const { colors } = useTheme()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const origin = session.origin ?? ""
  const isLocal = session.signIn === "local-bypass"
  const appleAvailable = useAppleSignInAvailable()
  const showApple = appleAvailable && session.authProviders.includes("apple")
  const showReview = session.authProviders.includes("review")

  const run = async (action: () => Promise<void>) => {
    if (busy) {
      return
    }
    setError(null)
    setBusy(true)
    try {
      await action()
    } catch (caught) {
      setError(describeError(caught, "Sign-in failed. Try again."))
    } finally {
      setBusy(false)
    }
  }

  const message = error ?? session.message

  const changeServer = () => {
    const confirmation = changeServerConfirmation(
      session.pendingInvite?.token ?? null
    )
    if (confirmation === null) {
      void run(actions.changeServer)
      return
    }
    Alert.alert(confirmation.title, confirmation.body, [
      { style: "cancel", text: "Cancel" },
      {
        onPress: () => void run(actions.changeServer),
        text: "Change server",
      },
    ])
  }

  return (
    <Screen contentStyle={{ justifyContent: "center" }}>
      <View style={{ gap: 8 }}>
        <AppText variant="display">Sign in</AppText>
        <AppText tone="muted">to {serverHost(origin)}</AppText>
        {session.signup === "invited" ? (
          <AppText tone="muted" variant="small">
            This server is invite-only. You need an invite to create an account.
          </AppText>
        ) : null}
      </View>

      {session.notice ? (
        <View
          style={{
            backgroundColor: colors.card,
            borderColor: colors.border,
            borderRadius: radii.card,
            borderWidth: 1,
            padding: 12,
          }}
        >
          <AppText variant="small">{session.notice}</AppText>
        </View>
      ) : null}

      {isLocal ? (
        <View style={{ gap: 12 }}>
          <AppText tone="muted">
            This server signs you in for local development.
          </AppText>
          <Button
            label="Continue"
            loading={busy}
            onPress={() => void run(actions.continueLocal)}
          />
        </View>
      ) : session.signIn === "google" ? (
        <View style={{ gap: 12 }}>
          <AppText tone="muted">
            {showApple
              ? "Sign in with the Google or Apple account you use for ChipIn."
              : "Sign in with the Google account you use for ChipIn."}
          </AppText>
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => void run(actions.signInWithGoogle)}
            style={({ pressed }) => ({
              alignItems: "center",
              backgroundColor: colors.card,
              borderColor: colors.border,
              borderRadius: 10,
              borderWidth: 1,
              flexDirection: "row",
              gap: 10,
              justifyContent: "center",
              minHeight: 48,
              opacity: pressed || busy ? 0.65 : 1,
              paddingHorizontal: 18,
            })}
          >
            <Ionicons color={colors.ink} name="logo-google" size={18} />
            <AppText variant="heading">Continue with Google</AppText>
          </Pressable>
          {showApple ? (
            <AppleSignInButton
              busy={busy}
              onPress={() => void run(actions.signInWithApple)}
            />
          ) : null}
        </View>
      ) : (
        <View style={{ gap: 12 }}>
          <Button
            label="Try again"
            loading={busy}
            onPress={() => void run(actions.retry)}
          />
        </View>
      )}

      {message ? <ErrorNotice message={message} /> : null}

      {showReview ? (
        <Pressable
          accessibilityRole="button"
          hitSlop={8}
          onPress={() => router.push("/review-sign-in")}
          style={({ pressed }) => ({
            alignSelf: "center",
            opacity: pressed ? 0.6 : 1,
          })}
        >
          <AppText tone="muted" variant="small">
            App Review sign-in
          </AppText>
        </Pressable>
      ) : null}

      <Button label="Change server" onPress={changeServer} variant="ghost" />
    </Screen>
  )
}
