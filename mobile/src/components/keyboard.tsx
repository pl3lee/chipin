import type { ComponentRef } from "react"
import { useCallback, useEffect, useRef, useState } from "react"
import type { LayoutChangeEvent } from "react-native"
import { Keyboard, Platform, type ScrollView } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { contentOffset, type ScrollLayout } from "@/lib/scroll-offset"
import { nextScrollTarget, type ScrollTarget } from "@/lib/scroll-target"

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
 * somewhere to travel to. A field is remembered by the offset its layout reports
 * and by the key of the view it sits in, so a field inside a form scrolls to
 * where that form and everything above it starts, not to its position inside
 * the form. The offset is resolved when the field gains focus rather than
 * measured at scroll time.
 *
 * `height` is the height the keyboard reports. Nothing scrolls while it is
 * closed, because then the keyboard covers nothing; the attempt happens once it
 * reports its height, and once more as it settles. The target is spent when its
 * field loses focus or the keyboard is dismissed, so a later keyboard change can
 * never replay a field that is not being edited.
 */
export function useScrollToFocused(height = 0) {
  const scrollRef = useRef<ComponentRef<typeof ScrollView> | null>(null)
  const layouts = useRef<Record<string, ScrollLayout>>({})
  const [target, setTarget] = useState<ScrollTarget | null>(null)
  const keyboardOpen = useRef(false)

  useEffect(() => {
    const open = height > 0
    const wasOpen = keyboardOpen.current
    keyboardOpen.current = open
    if (wasOpen && !open) {
      setTarget((current) =>
        nextScrollTarget(current, { kind: "keyboardHidden" })
      )
    }
  }, [height])

  useEffect(() => {
    if (!target || height === 0) {
      return
    }
    const scroll = () =>
      scrollRef.current?.scrollTo({
        animated: true,
        y: Math.max(0, target.y - 16),
      })
    // Framed so the layout that made the content tall enough has landed, then
    // repeated once the keyboard has settled and its height is final.
    const frame = requestAnimationFrame(scroll)
    const timer = setTimeout(scroll, 60)
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(timer)
    }
  }, [target, height])

  // `parent` is the key of the container the view sits in. Leave it out for a
  // view that is already a child of the scroll content.
  const remember = useCallback(
    (key: string, parent?: string) => (event: LayoutChangeEvent) => {
      layouts.current[key] = { parent, y: event.nativeEvent.layout.y }
    },
    []
  )

  const revealOnFocus = useCallback(
    (key: string) => () => {
      const y = contentOffset(layouts.current, key)
      if (y === undefined) {
        return
      }
      // The sequence makes a second focus on the same field scroll again.
      setTarget((current) =>
        nextScrollTarget(current, { key, kind: "focus", y })
      )
    },
    []
  )

  const releaseOnBlur = useCallback(
    (key: string) => () => {
      setTarget((current) => nextScrollTarget(current, { key, kind: "blur" }))
    },
    []
  )

  const scrollToKey = useCallback((key: string) => {
    const y = contentOffset(layouts.current, key)
    if (y === undefined) {
      return
    }
    scrollRef.current?.scrollTo({ animated: true, y: Math.max(0, y - 16) })
  }, [])

  return { releaseOnBlur, remember, revealOnFocus, scrollRef, scrollToKey }
}
