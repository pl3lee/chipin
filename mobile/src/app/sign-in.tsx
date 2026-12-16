import { useRouter } from "expo-router"
import { useState } from "react"
import { Pressable, View } from "react-native"

import {
  AppleSignInButton,
  useAppleSignInAvailable,
} from "@/components/apple-sign-in-button"
import { Button } from "@/components/button"
import { ConfirmSheet } from "@/components/confirm-sheet"
import { ErrorNotice } from "@/components/error-notice"
import { ProviderButton } from "@/components/provider-button"
import { Screen } from "@/components/screen"
import { AppText } from "@/components/text"
import { describeError } from "@/lib/errors"
import {
  type ChangeServerConfirmation,
  changeServerConfirmation,
} from "@/lib/onboarding"
import { serverHost } from "@/lib/server-url"
import { useSessionActions } from "@/session/provider"
import { useSession } from "@/session/use-session"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

function SignInLink({
  disabled = false,
  label,
  onPress,
}: {
  disabled?: boolean
  label: string
  onPress: () => void
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => ({
        alignItems: "center",
        justifyContent: "center",
        minHeight: 44,
        opacity: disabled ? 0.5 : pressed ? 0.6 : 1,
      })}
    >
      <AppText tone="muted" variant="small">
        {label}
      </AppText>
    </Pressable>
  )
}

export default function SignInScreen() {
  const router = useRouter()
  const session = useSession()
  const actions = useSessionActions()
  const { colors } = useTheme()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmChange, setConfirmChange] =
    useState<ChangeServerConfirmation | null>(null)
  const origin = session.origin ?? ""
  const isLocal = session.signIn === "local-bypass"
  const appleAvailable = useAppleSignInAvailable()
  const showApple = appleAvailable && session.authProviders.includes("apple")
  const showEmail = session.authProviders.includes("email")
  const serverMessage = session.message
  const unreachable = serverMessage !== null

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

  const message = error

  const changeServer = () => {
    const confirmation = changeServerConfirmation(
      session.pendingInvite?.token ?? null
    )
    if (confirmation === null) {
      void run(actions.changeServer)
      return
    }
    setConfirmChange(confirmation)
  }

  return (
    <Screen contentStyle={{ paddingTop: 32 }}>
      <View style={{ gap: 8 }}>
        <AppText variant="display">Sign in</AppText>
        <AppText tone="muted">to {serverHost(origin)}</AppText>
        {session.signup === "invited" && !unreachable ? (
          <AppText tone="muted" variant="small">
            This server is invite-only. You need an invite to create an account.
          </AppText>
        ) : null}
      </View>

      {serverMessage !== null ? <ErrorNotice message={serverMessage} /> : null}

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

      {unreachable ? (
        <View style={{ gap: 12 }}>
          <Button
            label="Retry"
            loading={busy}
            onPress={() => void run(actions.retry)}
          />
        </View>
      ) : isLocal ? (
        <View style={{ gap: 12 }}>
          <AppText tone="muted">
            This server signs you in for local development.
          </AppText>
          <Button
            label="Continue"
            loading={busy}
            onPress={() => void run(actions.continueLocal)}
          />
          {showEmail ? (
            <ProviderButton
              busy={busy}
              icon="mail-outline"
              label="Continue with email"
              onPress={() => router.push("/email-sign-in")}
            />
          ) : null}
        </View>
      ) : session.signIn === "google" ? (
        <View style={{ gap: 12 }}>
          {session.authProviders.includes("google") ? (
            <ProviderButton
              busy={busy}
              icon="logo-google"
              label="Continue with Google"
              onPress={() => void run(actions.signInWithGoogle)}
            />
          ) : null}
          {showApple ? (
            <AppleSignInButton
              busy={busy}
              onPress={() => void run(actions.signInWithApple)}
            />
          ) : null}
          {showEmail ? (
            <ProviderButton
              busy={busy}
              icon="mail-outline"
              label="Continue with email"
              onPress={() => router.push("/email-sign-in")}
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

      <View style={{ gap: 16, marginTop: 4 }}>
        <SignInLink
          disabled={busy}
          label="Change server"
          onPress={changeServer}
        />
      </View>

      <ConfirmSheet
        cancelLabel="Cancel"
        confirmLabel="Change server"
        message={confirmChange?.body}
        onCancel={() => setConfirmChange(null)}
        onConfirm={() => void run(actions.changeServer)}
        title={confirmChange?.title ?? ""}
        visible={confirmChange !== null}
      />
    </Screen>
  )
}
