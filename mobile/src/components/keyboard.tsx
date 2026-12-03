import type { ComponentRef } from "react"
import { useCallback, useEffect, useRef, useState } from "react"
import type { LayoutChangeEvent } from "react-native"
import { Keyboard, Platform, type ScrollView } from "react-native"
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

/**
 * Brings a field that takes focus to the top of its scroll, so the keyboard and
 * a bar pinned above it cannot cover the field being typed into.
 *
 * The scroll must pad its content by the keyboard height for the field to have
 * somewhere to travel to. A field is remembered by the offset its layout reports,
 * so it is looked up when it gains focus rather than measured at scroll time.
 */
export function useScrollToFocused() {
  const scrollRef = useRef<ComponentRef<typeof ScrollView> | null>(null)
  const offsets = useRef<Record<string, number>>({})
  const [target, setTarget] = useState<{ seq: number; y: number } | null>(null)

  useEffect(() => {
    if (!target) {
      return
    }
    scrollRef.current?.scrollTo({
      animated: true,
      y: Math.max(0, target.y - 16),
    })
  }, [target])

  const remember = useCallback(
    (key: string) => (event: LayoutChangeEvent) => {
      offsets.current[key] = event.nativeEvent.layout.y
    },
    []
  )

  const revealOnFocus = useCallback(
    (key: string) => () => {
      const y = offsets.current[key]
      if (y === undefined) {
        return
      }
      // The sequence makes a second focus on the same field scroll again.
      setTarget((current) => ({ seq: (current?.seq ?? 0) + 1, y }))
    },
    []
  )

  return { remember, revealOnFocus, scrollRef }
}
