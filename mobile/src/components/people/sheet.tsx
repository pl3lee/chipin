import { Ionicons } from "@expo/vector-icons"
import type { ReactNode } from "react"
import { useEffect, useState } from "react"
import {
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  useWindowDimensions,
  View,
} from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"

import { BottomSheetModal } from "@/components/bottom-sheet-modal"
import { AppText } from "@/components/text"
import { useTheme } from "@/theme/use-theme"

const SHEET_MAX_WIDTH = 560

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
  const { colors } = useTheme()
  const { height } = useWindowDimensions()
  const [keyboard, setKeyboard] = useState({ height: 0, screenY: 0 })

  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", (event) =>
      setKeyboard({
        height: Math.round(event.endCoordinates.height),
        screenY: Math.round(event.endCoordinates.screenY),
      })
    )
    const hide = Keyboard.addListener("keyboardDidHide", () =>
      setKeyboard({ height: 0, screenY: 0 })
    )
    return () => {
      show.remove()
      hide.remove()
    }
  }, [])

  const keyboardOpen = keyboard.height > 0
  const statusBarHeight =
    Platform.OS === "android" ? (StatusBar.currentHeight ?? 0) : 0
  const keyboardOverlap =
    !keyboardOpen || keyboard.screenY === 0
      ? 0
      : Math.max(
          0,
          Math.min(keyboard.height, statusBarHeight + height - keyboard.screenY)
        )
  const availableHeight = Math.max(0, height - keyboardOverlap)
  const maxHeight = Math.max(
    180,
    Math.min(availableHeight - (keyboardOpen ? 0 : 8), height * 0.92)
  )

  return (
    <BottomSheetModal onClose={onClose} visible={visible}>
      <View style={{ paddingBottom: keyboardOverlap }}>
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
          <ScrollView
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
        </SafeAreaView>
      </View>
    </BottomSheetModal>
  )
}
