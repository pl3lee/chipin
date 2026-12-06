import { Ionicons } from "@expo/vector-icons"
import type { ReactNode } from "react"
import {
  Modal,
  Pressable,
  ScrollView,
  useWindowDimensions,
  View,
} from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"

import { useKeyboardHeight } from "@/components/keyboard"
import { AppText } from "@/components/text"
import { useTheme } from "@/theme/use-theme"

const SHEET_MAX_WIDTH = 560

export function Sheet({
  children,
  onClose,
  onDismiss,
  title,
  visible,
}: {
  children: ReactNode
  onClose: () => void
  onDismiss?: () => void
  title: string
  visible: boolean
}) {
  const { colors } = useTheme()
  const { height } = useWindowDimensions()
  const keyboardHeight = useKeyboardHeight()
  // Leave the gesture bar and the keyboard their own room so the card never
  // runs off the bottom edge of the screen.
  const maxHeight = Math.max(
    240,
    Math.min(height * 0.85, height - keyboardHeight - 64)
  )

  return (
    <Modal
      animationType="slide"
      onDismiss={onDismiss}
      onRequestClose={onClose}
      transparent
      visible={visible}
    >
      <View
        style={{
          backgroundColor: colors.overlay,
          flex: 1,
          justifyContent: "flex-end",
        }}
      >
        <Pressable
          accessibilityLabel="Close"
          accessibilityRole="button"
          onPress={onClose}
          style={{ flex: 1 }}
        />
        <View style={{ paddingBottom: keyboardHeight }}>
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
              marginBottom: keyboardHeight > 0 ? 0 : 8,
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
      </View>
    </Modal>
  )
}
