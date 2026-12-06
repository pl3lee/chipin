import type { ReactNode } from "react"
import { useEffect, useRef, useState } from "react"
import type { LayoutChangeEvent } from "react-native"
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Modal,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native"

import { sheetMotion, sheetSlide } from "@/lib/sheet-motion"
import { useTheme } from "@/theme/use-theme"

/**
 * The one bottom sheet a screen builds: the backdrop fades where it is and only
 * the panel travels, in from the bottom edge and back out on close. The panel
 * arrives as children, keeping its own styles, keyboard padding and safe area.
 */
export function BottomSheetModal({
  backdropLabel = "Close",
  children,
  onClose,
  onDismiss,
  statusBarTranslucent,
  visible,
}: {
  backdropLabel?: string
  children: ReactNode
  onClose: () => void
  onDismiss?: () => void
  statusBarTranslucent?: boolean
  visible: boolean
}) {
  const { colors } = useTheme()
  const { height: windowHeight } = useWindowDimensions()
  const [mounted, setMounted] = useState(visible)
  const [panelHeight, setPanelHeight] = useState<number | null>(null)
  const [reduceMotion, setReduceMotion] = useState(false)
  const progress = useRef(new Animated.Value(visible ? 1 : 0)).current

  useEffect(() => {
    let listening = true
    void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (listening) {
        setReduceMotion(enabled)
      }
    })
    const subscription = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      setReduceMotion
    )
    return () => {
      listening = false
      subscription.remove()
    }
  }, [])

  useEffect(() => {
    if (visible) {
      setMounted(true)
    }
  }, [visible])

  useEffect(() => {
    const motion = sheetMotion(visible, mounted)
    if (!motion) {
      return
    }
    const animation = Animated.timing(progress, {
      duration: motion.durationMs,
      easing:
        motion.easing === "ease-in"
          ? Easing.in(Easing.cubic)
          : Easing.out(Easing.cubic),
      toValue: motion.toValue,
      useNativeDriver: true,
    })
    // React Native presents a modal on the frame after it is committed, so a
    // motion started now can run behind the presentation; it starts next frame.
    // https://reactnative.dev/docs/modal
    const frame = requestAnimationFrame(() => {
      animation.start(({ finished }) => {
        if (finished && motion.hides) {
          setMounted(false)
        }
      })
    })
    return () => {
      cancelAnimationFrame(frame)
      animation.stop()
    }
  }, [mounted, progress, visible])

  const slide = sheetSlide(panelHeight, windowHeight, reduceMotion)
  const translateY = progress.interpolate({
    extrapolate: "clamp",
    inputRange: [0, 1],
    outputRange: [slide, 0],
  })
  const measure = (event: LayoutChangeEvent) => {
    setPanelHeight(event.nativeEvent.layout.height)
  }

  return (
    <Modal
      animationType="none"
      onDismiss={onDismiss}
      onRequestClose={onClose}
      statusBarTranslucent={statusBarTranslucent}
      transparent
      visible={mounted}
    >
      <View style={{ flex: 1 }}>
        <Animated.View
          style={{
            backgroundColor: colors.overlay,
            bottom: 0,
            left: 0,
            opacity: progress,
            position: "absolute",
            right: 0,
            top: 0,
          }}
        >
          <Pressable
            accessible
            accessibilityLabel={backdropLabel}
            accessibilityRole="button"
            onPress={onClose}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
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
          {children}
        </Animated.View>
      </View>
    </Modal>
  )
}
