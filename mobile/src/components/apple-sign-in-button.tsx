import * as AppleAuthentication from "expo-apple-authentication"
import { useEffect, useState } from "react"
import { Platform } from "react-native"

import { useTheme } from "@/theme/use-theme"

// The sheet is part of iOS, so a simulator, a non-iOS device or a build without
// the entitlement hides the button instead of offering a tap that cannot work.
export const isAppleSignInAvailable = async (): Promise<boolean> => {
  if (Platform.OS !== "ios") {
    return false
  }

  try {
    return await AppleAuthentication.isAvailableAsync()
  } catch {
    return false
  }
}

export const useAppleSignInAvailable = (): boolean => {
  const [available, setAvailable] = useState(false)

  useEffect(() => {
    let live = true
    isAppleSignInAvailable()
      .then((result) => {
        if (live) {
          setAvailable(result)
        }
      })
      .catch(() => undefined)

    return () => {
      live = false
    }
  }, [])

  return available
}

export function AppleSignInButton({
  busy = false,
  onPress,
}: {
  busy?: boolean
  onPress: () => void
}) {
  const { scheme } = useTheme()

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
