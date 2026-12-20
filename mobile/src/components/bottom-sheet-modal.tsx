import type { ComponentRef, ReactNode } from "react"
import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
} from "react"
import type { LayoutChangeEvent } from "react-native"
import {
  Animated,
  Easing,
  Modal,
  Platform,
  Pressable,
  useWindowDimensions,
  View,
} from "react-native"

import { createSheetPresses } from "@/lib/sheet-presses"
import { useReducedMotion } from "@/lib/use-reduced-motion"
import { noteModalClosed, noteModalOpened } from "@/telemetry/replay"
import { useTheme } from "@/theme/use-theme"

const OPEN_MS = 250
const CLOSE_MS = 200

// iOS presents one view controller at a time, so a row that presents another
// one (an alert, the share sheet, a modal) is dropped when it runs while the
// sheet is still dismissing. `Modal.onDismiss` fires on iOS only, once the
// dismissal finished, so every other platform has the end of the exit animation
// say the sheet is gone.
// https://reactnative.dev/docs/modal#ondismiss
const RELEASES_ON_DISMISS = Platform.OS === "ios"

type SheetAction = (action: () => void) => void

const SheetActionContext = createContext<SheetAction | null>(null)

const SheetModalHeightContext = createContext(0)
const SheetModalShownContext = createContext(false)

export function useSheetModalShown(): boolean {
  return useContext(SheetModalShownContext)
}

const newPresentation = () => ({ id: Symbol(), shown: false })

/** Height of the modal window the sheet panel lives in, which may itself resize under the keyboard. */
export function useSheetModalHeight(): number {
  return useContext(SheetModalHeightContext)
}

/** A row's way out: it closes the sheet and runs the action once it is gone. */
export function useSheetAction(): SheetAction {
  const action = useContext(SheetActionContext)
  if (action === null) {
    throw new Error("useSheetAction needs the sheet around its row.")
  }
  return action
}

/**
 * The one bottom sheet a screen builds: the backdrop fades where it is and only
 * the panel travels, in from the bottom edge and back out on close. The panel
 * arrives as children, keeping its own styles, keyboard padding and safe area.
 */
export function BottomSheetModal({
  backdropLabel = "Close",
  children,
  onClose,
  onDismissed,
  statusBarTranslucent,
  visible,
}: {
  backdropLabel?: string
  children: ReactNode
  onClose: () => void
  onDismissed?: () => void
  statusBarTranslucent?: boolean
  visible: boolean
}) {
  const { colors } = useTheme()
  const { height: windowHeight } = useWindowDimensions()
  const [presses] = useState(createSheetPresses)
  const [presentation, setPresentation] = useState(() =>
    visible ? newPresentation() : null
  )
  if (visible && presentation === null) {
    setPresentation(newPresentation())
  }
  const mounted = presentation !== null
  const presentationId = presentation?.id
  const [panelHeight, setPanelHeight] = useState<number | null>(null)
  const [modalHeight, setModalHeight] = useState(0)
  const reduceMotion = useReducedMotion(visible)
  const progress = useRef(new Animated.Value(0)).current

  const runInSheet = useCallback(
    (action: () => void) => presses.press(action, onClose),
    [onClose, presses]
  )
  const dismissedNotified = useRef(false)
  const onDismissedRef = useRef(onDismissed)
  onDismissedRef.current = onDismissed
  const notifyDismissed = useCallback(() => {
    presses.dismissed()
    if (!dismissedNotified.current) {
      dismissedNotified.current = true
      onDismissedRef.current?.()
    }
  }, [presses])

  // Session replay stops while a sheet is mounted: sheet content is never
  // recorded, whatever route sits underneath it.
  const noteSheetMount = useCallback(
    (node: ComponentRef<typeof View> | null) => {
      if (node === null) {
        noteModalClosed()
      } else {
        noteModalOpened()
      }
    },
    []
  )

  useLayoutEffect(() => {
    if (!visible && !mounted) {
      return
    }
    if (visible) {
      dismissedNotified.current = false
      presses.opened()
    }
    const opening = visible
    const animation = Animated.timing(progress, {
      duration: opening ? OPEN_MS : CLOSE_MS,
      easing: opening ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
      toValue: opening ? 1 : 0,
      useNativeDriver: true,
    })
    // React Native presents a modal on the frame after it is committed, so a
    // motion started now can run behind the presentation; it starts next frame.
    // https://reactnative.dev/docs/modal
    const frame = requestAnimationFrame(() => {
      animation.start(({ finished }) => {
        if (!finished || opening) {
          return
        }
        setPresentation(null)
        if (!RELEASES_ON_DISMISS) {
          notifyDismissed()
        }
      })
    })
    return () => {
      cancelAnimationFrame(frame)
      animation.stop()
    }
  }, [mounted, notifyDismissed, presses, progress, visible])

  const slide = reduceMotion ? 0 : (panelHeight ?? windowHeight)
  const translateY = progress.interpolate({
    extrapolate: "clamp",
    inputRange: [0, 1],
    outputRange: [slide, 0],
  })
  const measure = (event: LayoutChangeEvent) => {
    setPanelHeight(event.nativeEvent.layout.height)
  }

  return (
    <SheetActionContext.Provider value={runInSheet}>
      <SheetModalHeightContext.Provider value={modalHeight}>
        <Modal
          animationType="none"
          onDismiss={notifyDismissed}
          onRequestClose={onClose}
          onShow={() => {
            setPresentation((current) =>
              current && current.id === presentationId && !current.shown
                ? { ...current, shown: true }
                : current
            )
          }}
          statusBarTranslucent={statusBarTranslucent}
          transparent
          visible={mounted}
        >
          <View
            onLayout={(event) =>
              setModalHeight(event.nativeEvent.layout.height)
            }
            ref={noteSheetMount}
            pointerEvents={visible ? "auto" : "none"}
            style={{ flex: 1 }}
          >
            <Animated.View
              pointerEvents="none"
              style={{
                backgroundColor: colors.overlay,
                bottom: 0,
                left: 0,
                opacity: progress,
                position: "absolute",
                right: 0,
                top: 0,
              }}
            />
            <Pressable
              accessible
              accessibilityLabel={backdropLabel}
              accessibilityRole="button"
              onPress={onClose}
              style={{
                bottom: panelHeight ?? windowHeight,
                left: 0,
                position: "absolute",
                right: 0,
                top: 0,
              }}
            />
            <Animated.View
              onLayout={measure}
              style={{
                bottom: 0,
                left: 0,
                opacity: reduceMotion ? progress : 1,
                position: "absolute",
                right: 0,
                transform: [{ translateY }],
              }}
            >
              <SheetModalShownContext.Provider
                value={visible && presentation?.shown === true}
              >
                {children}
              </SheetModalShownContext.Provider>
            </Animated.View>
          </View>
        </Modal>
      </SheetModalHeightContext.Provider>
    </SheetActionContext.Provider>
  )
}
