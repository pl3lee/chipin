import { Ionicons } from "@expo/vector-icons"
import type { ReactNode } from "react"
import { createContext, useContext } from "react"
import {
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  useWindowDimensions,
  View,
} from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"

import {
  BottomSheetModal,
  useSheetModalHeight,
} from "@/components/bottom-sheet-modal"
import {
  keyboardOverlap,
  useKeyboardHeight,
  useKeyboardMetrics,
  useScrollToFocused,
} from "@/components/keyboard"
import { AppText } from "@/components/text"
import { useTheme } from "@/theme/use-theme"

const SHEET_MAX_WIDTH = 560

type SheetScroll = {
  remember: ReturnType<typeof useScrollToFocused>["remember"]
  releaseOnBlur: ReturnType<typeof useScrollToFocused>["releaseOnBlur"]
  revealOnFocus: ReturnType<typeof useScrollToFocused>["revealOnFocus"]
}

const SheetScrollContext = createContext<SheetScroll | null>(null)

/** Field helpers for sheets whose body scrolls: reveal a focused field over the keyboard. */
export function useSheetScroll(): SheetScroll | null {
  return useContext(SheetScrollContext)
}

export function Sheet({
  children,
  onClose,
  showClose = true,
  title,
  visible,
}: {
  children: ReactNode
  onClose: () => void
  showClose?: boolean
  title: string
  visible: boolean
}) {
  return (
    <BottomSheetModal onClose={onClose} visible={visible}>
      <SheetPanel onClose={onClose} showClose={showClose} title={title}>
        {children}
      </SheetPanel>
    </BottomSheetModal>
  )
}

function SheetPanel({
  children,
  onClose,
  showClose,
  title,
}: {
  children: ReactNode
  onClose: () => void
  showClose: boolean
  title: string
}) {
  const { colors } = useTheme()
  const { height } = useWindowDimensions()
  const modalHeight = useSheetModalHeight()
  const keyboardMetrics = useKeyboardMetrics()
  const activityLift = useKeyboardHeight()
  const statusBarHeight =
    Platform.OS === "android" ? (StatusBar.currentHeight ?? 0) : 0
  const keyboardLift =
    modalHeight > 0
      ? keyboardOverlap({
          height: keyboardMetrics.height,
          rootHeight: modalHeight + statusBarHeight,
          screenY: keyboardMetrics.screenY,
        })
      : activityLift
  const keyboardOpen = keyboardMetrics.height > 0
  const { releaseOnBlur, remember, revealOnFocus, scrollRef } =
    useScrollToFocused(keyboardLift)
  const availableHeight = Math.max(
    0,
    (modalHeight > 0 ? modalHeight : height) - keyboardLift
  )
  const maxHeight = Math.max(
    180,
    Math.min(availableHeight - (keyboardOpen ? 0 : 8), height * 0.92)
  )

  return (
    <View style={{ paddingBottom: keyboardLift }}>
      <SafeAreaView
        edges={["bottom"]}
        style={{
          alignSelf: "center",
          backgroundColor: colors.page,
          borderColor: colors.border,
          borderBottomLeftRadius: 20,
          borderBottomRightRadius: 20,
          borderTopLeftRadius: 20,
          borderTopRightRadius: 20,
          borderTopWidth: 1,
          marginBottom: keyboardOpen ? 0 : 8,
          maxHeight,
          maxWidth: SHEET_MAX_WIDTH,
          width: "100%",
        }}
      >
        <View
          style={{
            alignItems: "center",
            flexDirection: "row",
            gap: 8,
            paddingHorizontal: 20,
            paddingTop: 16,
            paddingBottom: 8,
          }}
        >
          <AppText style={{ flex: 1 }} variant="title">
            {title}
          </AppText>
          {showClose ? (
            <Pressable
              accessibilityLabel="Close"
              accessibilityRole="button"
              hitSlop={8}
              onPress={onClose}
              style={({ pressed }) => ({
                alignItems: "center",
                height: 44,
                justifyContent: "center",
                opacity: pressed ? 0.6 : 1,
                width: 44,
              })}
            >
              <Ionicons color={colors.muted} name="close" size={24} />
            </Pressable>
          ) : null}
        </View>
        <SheetScrollContext.Provider
          value={{ remember, releaseOnBlur, revealOnFocus }}
        >
          <ScrollView
            ref={scrollRef}
            style={{ flexShrink: 1 }}
            contentContainerStyle={{
              gap: 16,
              paddingBottom: 24,
              paddingHorizontal: 20,
              paddingTop: 8,
            }}
            keyboardShouldPersistTaps="handled"
          >
            {children}
          </ScrollView>
        </SheetScrollContext.Provider>
      </SafeAreaView>
    </View>
  )
}
