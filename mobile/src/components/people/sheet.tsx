import { Ionicons } from "@expo/vector-icons"
import type { ReactNode } from "react"
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  useWindowDimensions,
  View,
} from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"

import { AppText } from "@/components/text"
import { useTheme } from "@/theme/use-theme"

const SHEET_MAX_WIDTH = 560

export function Sheet({
  children,
  onClose,
  title,
  visible,
}: {
  children: ReactNode
  onClose: () => void
  title: string
  visible: boolean
}) {
  const { colors } = useTheme()
  const { height } = useWindowDimensions()

  return (
    <Modal
      animationType="slide"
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
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <SafeAreaView
            edges={["bottom"]}
            style={{
              alignSelf: "center",
              backgroundColor: colors.page,
              borderColor: colors.border,
              borderTopLeftRadius: 20,
              borderTopRightRadius: 20,
              borderTopWidth: 1,
              maxHeight: height * 0.85,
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
        </KeyboardAvoidingView>
      </View>
    </Modal>
  )
}
