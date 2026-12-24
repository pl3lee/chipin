import type { ComponentRef, ReactNode } from "react"
import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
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

const CLOSED_KEYBOARD: KeyboardMetrics = { height: 0, screenY: 0 }
const keyboardListeners = new Set<() => void>()
let keyboardMetrics: KeyboardMetrics = CLOSED_KEYBOARD
let keyboardSubscriptions: { remove(): void }[] | null = null

function emitKeyboardMetrics() {
  for (const listener of keyboardListeners) {
    listener()
  }
}

function setKeyboardMetrics(next: KeyboardMetrics) {
  if (
    next.height === keyboardMetrics.height &&
    next.screenY === keyboardMetrics.screenY
  ) {
    return
  }
  keyboardMetrics = next
  emitKeyboardMetrics()
}

function subscribeKeyboardMetrics(listener: () => void) {
  keyboardListeners.add(listener)
  if (keyboardSubscriptions === null) {
    const show = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow",
      (event) =>
        setKeyboardMetrics({
          height: Math.round(event.endCoordinates.height),
          screenY: Math.round(event.endCoordinates.screenY),
        })
    )
    const hide = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide",
      () => setKeyboardMetrics(CLOSED_KEYBOARD)
    )
    keyboardSubscriptions = [show, hide]
  }

  return () => {
    keyboardListeners.delete(listener)
    if (keyboardListeners.size === 0 && keyboardSubscriptions !== null) {
      for (const subscription of keyboardSubscriptions) {
        subscription.remove()
      }
      keyboardSubscriptions = null
      keyboardMetrics = CLOSED_KEYBOARD
    }
  }
}

const getKeyboardMetrics = (): KeyboardMetrics => keyboardMetrics
const getServerKeyboardMetrics = (): KeyboardMetrics => CLOSED_KEYBOARD

export function useKeyboardMetrics(): KeyboardMetrics {
  return useSyncExternalStore(
    subscribeKeyboardMetrics,
    getKeyboardMetrics,
    getServerKeyboardMetrics
  )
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

export type KeyboardScrollPlan = {
  target: ScrollTarget | null
  wasOpen: boolean
  y: number | null
}

/**
 * What a keyboard transition asks the scroll to do for the field that has
 * focus. A closed keyboard holds the target until it opens, an open keyboard
 * gives the one offset to reveal it, and hiding spends the target so it cannot
 * replay on the next open.
 */
export function planKeyboardScroll(input: {
  height: number
  target: ScrollTarget | null
  wasOpen: boolean
}): KeyboardScrollPlan {
  const open = input.height > 0
  if (input.wasOpen && !open) {
    return {
      target:
        input.target === null
          ? null
          : nextScrollTarget(input.target, { kind: "keyboardHidden" }),
      wasOpen: open,
      y: null,
    }
  }
  return {
    target: input.target,
    wasOpen: open,
    y: open && input.target !== null ? Math.max(0, input.target.y - 16) : null,
  }
}

/**
 * Uses the raw keyboard height when the measured overlap is smaller, so an
 * Android window resize that reports no overlap still opens the scroll.
 */
export const keyboardScrollHeight = (
  height: number,
  rawHeight: number
): number => Math.max(height, rawHeight)

/**
 * iOS ScrollViews own the keyboard inset so their animation stays in step;
 * other platforms pad the viewport in JS.
 */
export const keyboardInsetMode = (platform: string): "native" | "padding" =>
  platform === "ios" ? "native" : "padding"

export const keyboardViewportPadding = (
  platform: string,
  height: number
): number => (keyboardInsetMode(platform) === "native" ? 0 : height)

/**
 * A footer outside the ScrollView needs the whole column to shrink so both it
 * and the composer stay above the keyboard. iOS does that with an animated
 * column inset; without a footer the ScrollView owns the native inset.
 */
export type KeyboardPresentation =
  | "native-scroll"
  | "animated-column"
  | "padding"

export const keyboardPresentation = (
  platform: string,
  hasFooter: boolean
): KeyboardPresentation => {
  if (platform !== "ios") {
    return "padding"
  }
  return hasFooter ? "animated-column" : "native-scroll"
}

export type KeyboardScrollAttempt = { seq: number; y: number }

export function nextKeyboardScrollAttempt(input: {
  target: ScrollTarget | null
  y: number | null
  scrolledSeq: number | null
}): KeyboardScrollAttempt | null {
  if (input.target === null || input.y === null) {
    return null
  }
  if (input.scrolledSeq === input.target.seq) {
    return null
  }
  return { seq: input.target.seq, y: input.y }
}

export function scheduleKeyboardScrollFrame(input: {
  execute: () => boolean
  markScrolled: () => void
  requestFrame?: (callback: () => void) => number
  cancelFrame?: (handle: number) => void
}): () => void {
  const requestFrame = input.requestFrame ?? requestAnimationFrame
  const cancelFrame = input.cancelFrame ?? cancelAnimationFrame
  const frame = requestFrame(() => {
    if (input.execute()) {
      input.markScrolled()
    }
  })
  return () => cancelFrame(frame)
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
 * `height` is the keyboard overlap the view reserves; the raw Keyboard metric
 * height remains a fallback so an Android resize with zero overlap still opens
 * the scroll. Nothing scrolls while the keyboard is closed; the attempt happens
 * once it opens. The target is spent only when its scroll executes, and when
 * its field loses focus or the keyboard is dismissed, so a later keyboard
 * change can never replay a field that is not being edited.
 *
 * Pass `nativeKeyboardInsets` when an iOS ScrollView handles the keyboard
 * inset itself: its animated reveal brings the focused field into view with
 * keyboard motion, while later layout changes still scroll in JS.
 */
export function useScrollToFocused(height = 0, nativeKeyboardInsets = false) {
  const scrollRef = useRef<ComponentRef<typeof ScrollView> | null>(null)
  const layouts = useRef<Record<string, ScrollLayout>>({})
  const [target, setTarget] = useState<ScrollTarget | null>(null)
  const keyboardOpen = useRef(false)
  const scrolledSeq = useRef<number | null>(null)
  const metrics = useKeyboardMetrics()
  const keyboardHeight = keyboardScrollHeight(height, metrics.height)

  useLayoutEffect(() => {
    const wasOpen = keyboardOpen.current
    const plan = planKeyboardScroll({
      height: keyboardHeight,
      target,
      wasOpen,
    })
    keyboardOpen.current = plan.wasOpen
    if (plan.target !== target) {
      if (plan.target === null) {
        scrolledSeq.current = null
      }
      setTarget(plan.target)
      return
    }
    if (plan.target === null) {
      scrolledSeq.current = null
      return
    }
    const attempt = nextKeyboardScrollAttempt({
      target: plan.target,
      y: plan.y,
      scrolledSeq: scrolledSeq.current,
    })
    if (attempt === null) {
      return
    }
    if (nativeKeyboardInsets && plan.wasOpen && !wasOpen) {
      // The ScrollView's native keyboard inset brings the focused field into
      // view with keyboard motion, so a JS scroll here would replay it.
      scrolledSeq.current = attempt.seq
      return
    }
    // Framed so the layout that made the content tall enough has landed, then
    // moved once with the keyboard transition rather than replaying it.
    return scheduleKeyboardScrollFrame({
      execute: () => {
        const scroll = scrollRef.current
        if (scroll === null) {
          return false
        }
        scroll.scrollTo({ animated: true, y: attempt.y })
        return true
      },
      markScrolled: () => {
        scrolledSeq.current = attempt.seq
      },
    })
  }, [keyboardHeight, nativeKeyboardInsets, target])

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
