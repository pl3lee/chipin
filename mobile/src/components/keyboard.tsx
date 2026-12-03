import { useEffect, useState } from "react"
import { Keyboard, Platform } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"

/**
 * How many dp the on-screen keyboard covers at the bottom of the window.
 *
 * Edge-to-edge Android paints the keyboard over the app instead of resizing the
 * window, and React Native's KeyboardAvoidingView still measures against a frame
 * that no longer matches, so it leaves the last row of a screen under the keys.
 * Screens pad by the height reported here instead.
 *
 * Android reports the keyboard from the bottom of the navigation inset it
 * covers, while the app window runs under that inset, so the inset is added
 * back. iOS already reports the full covered height.
 */
export function useKeyboardHeight(): number {
  const [height, setHeight] = useState(0)
  const insets = useSafeAreaInsets()

  useEffect(() => {
    const show = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow",
      (event) => setHeight(Math.round(event.endCoordinates.height))
    )
    const hide = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide",
      () => setHeight(0)
    )

    return () => {
      show.remove()
      hide.remove()
    }
  }, [])

  if (height === 0) {
    return 0
  }

  return Platform.OS === "android" ? height + insets.bottom : height
}
