import type { ComponentRef, ReactNode } from "react"
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react"
import type { LayoutChangeEvent } from "react-native"
import { Keyboard, Platform, type ScrollView, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { contentOffset, type ScrollLayout } from "@/lib/scroll-offset"
import { nextScrollTarget, type ScrollTarget } from "@/lib/scroll-target"

const KeyboardFrameContext = createContext(0)

export function KeyboardFrameRoot({ children }: { children: ReactNode }) {
  const [height, setHeight] = useState(0)

  return (
    <KeyboardFrameContext.Provider value={height}>
      <View
        onLayout={(event) => setHeight(event.nativeEvent.layout.height)}
        style={{ flex: 1 }}
      >
        {children}
      </View>
    </KeyboardFrameContext.Provider>
  )
}

type KeyboardMetrics = { height: number; screenY: number }

export function useKeyboardMetrics(): KeyboardMetrics {
  const [metrics, setMetrics] = useState<KeyboardMetrics>({
    height: 0,
    screenY: 0,
  })

  useEffect(() => {
    const show = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow",
      (event) =>
        setMetrics({
          height: Math.round(event.endCoordinates.height),
          screenY: Math.round(event.endCoordinates.screenY),
        })
    )
    const hide = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide",
      () => setMetrics({ height: 0, screenY: 0 })
    )

    return () => {
      show.remove()
      hide.remove()
    }
  }, [])

  return metrics
}

export function keyboardOverlap(input: {
  height: number
  rootHeight: number
  screenY: number
}): number {
  if (input.height === 0) {
    return 0
  }
  if (input.rootHeight > 0 && input.screenY > 0) {
    return Math.max(0, Math.round(input.rootHeight - input.screenY))
  }
  return input.height
}

/**
 * How many dp the on-screen keyboard actually covers of the app window.
 *
 * The window may resize under the keyboard, as Android does, or the keyboard
 * may paint over it, as on iOS. Comparing the measured root height with the
 * keyboard's top edge gives the part still covered in either case.
 */
export function useKeyboardHeight(): number {
  const metrics = useKeyboardMetrics()
  const rootHeight = useContext(KeyboardFrameContext)
  const insets = useSafeAreaInsets()

  if (metrics.height === 0) {
    return 0
  }
  if (rootHeight > 0 && metrics.screenY > 0) {
    return keyboardOverlap({ ...metrics, rootHeight })
  }

  return Platform.OS === "android"
    ? metrics.height + insets.bottom
    : metrics.height
}

export function useKeyboardVisible(): boolean {
  return useKeyboardMetrics().height > 0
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
  const metrics = useKeyboardMetrics()
  const keyboardHeight = Math.max(height, metrics.height)

  useEffect(() => {
    const open = keyboardHeight > 0
    const wasOpen = keyboardOpen.current
    keyboardOpen.current = open
    if (wasOpen && !open) {
      setTarget((current) =>
        nextScrollTarget(current, { kind: "keyboardHidden" })
      )
    }
  }, [keyboardHeight])

  useEffect(() => {
    if (!target || keyboardHeight === 0) {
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
  }, [target, keyboardHeight])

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
