import { Ionicons } from "@expo/vector-icons"
import * as AppleAuthentication from "expo-apple-authentication"
import { useSyncExternalStore } from "react"
import { Platform, Pressable, Text } from "react-native"

import { useTheme } from "@/theme/use-theme"

// iOS signs in with Apple's own sheet, so a simulator or a build without the
// entitlement hides the button instead of offering a tap that cannot work.
// Android has no Apple sheet: it takes the same browser handoff as Google.
export const isAppleSignInAvailable = async (): Promise<boolean> => {
  if (Platform.OS === "android") {
    return true
  }
  if (Platform.OS !== "ios") {
    return false
  }

  try {
    return await AppleAuthentication.isAvailableAsync()
  } catch {
    return false
  }
}

let appleSignInAvailable: boolean | null = null
let appleSignInPending = false
const appleSignInListeners = new Set<() => void>()

const notifyAppleSignIn = () => {
  for (const listener of appleSignInListeners) {
    listener()
  }
}

const loadAppleSignInAvailability = () => {
  if (appleSignInPending || appleSignInAvailable !== null) {
    return
  }
  appleSignInPending = true
  void isAppleSignInAvailable()
    .then((result) => {
      appleSignInAvailable = result
      appleSignInPending = false
      notifyAppleSignIn()
    })
    .catch(() => {
      appleSignInAvailable = false
      appleSignInPending = false
      notifyAppleSignIn()
    })
}

const subscribeAppleSignIn = (listener: () => void) => {
  appleSignInListeners.add(listener)
  loadAppleSignInAvailability()
  return () => {
    appleSignInListeners.delete(listener)
  }
}

const getAppleSignInAvailable = () => appleSignInAvailable === true
const getAppleSignInServerAvailable = () => false

export const useAppleSignInAvailable = (): boolean =>
  useSyncExternalStore(
    subscribeAppleSignIn,
    getAppleSignInAvailable,
    getAppleSignInServerAvailable
  )

// Apple's button guidelines: the Apple logo and the exact words "Sign in with
// Apple", black on a light page and white with a hairline border on a dark one,
// and no other branding inside the button.
const buttonPalette = (scheme: "dark" | "light") =>
  scheme === "dark"
    ? { background: "#FFFFFF", border: "#00000033", label: "#000000" }
    : { background: "#000000", border: "#000000", label: "#FFFFFF" }

export function AppleSignInButton({
  busy = false,
  onPress,
}: {
  busy?: boolean
  onPress: () => void
}) {
  const { scheme } = useTheme()

  if (Platform.OS === "ios") {
    return (
      <AppleAuthentication.AppleAuthenticationButton
        buttonStyle={
          scheme === "dark"
            ? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE
            : AppleAuthentication.AppleAuthenticationButtonStyle.BLACK
        }
        buttonType={AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN}
        cornerRadius={10}
        onPress={onPress}
        style={{ height: 48, opacity: busy ? 0.65 : 1, width: "100%" }}
      />
    )
  }

  const palette = buttonPalette(scheme)

  return (
    <Pressable
      accessibilityLabel="Sign in with Apple"
      accessibilityRole="button"
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => ({
        alignItems: "center",
        backgroundColor: palette.background,
        borderColor: palette.border,
        borderRadius: 10,
        borderWidth: scheme === "dark" ? 1 : 0,
        flexDirection: "row",
        gap: 8,
        justifyContent: "center",
        minHeight: 48,
        opacity: pressed || busy ? 0.65 : 1,
        paddingHorizontal: 18,
      })}
    >
      <Ionicons color={palette.label} name="logo-apple" size={20} />
      <Text
        style={{
          color: palette.label,
          fontSize: 18,
          fontWeight: "600",
          letterSpacing: 0,
        }}
      >
        Sign in with Apple
      </Text>
    </Pressable>
  )
}
