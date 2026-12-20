import { Ionicons } from "@expo/vector-icons"
import { useFocusEffect } from "expo-router"
import type { ReactNode } from "react"
import { useCallback } from "react"
import {
  BackHandler,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"

import { ContentColumn } from "@/components/screen"
import { AppText } from "@/components/text"
import { useReducedMotion } from "@/lib/use-reduced-motion"
import { useTheme } from "@/theme/use-theme"

export function EditorSheet({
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
  const reduceMotion = useReducedMotion(visible)

  useFocusEffect(
    useCallback(() => {
      if (!visible) {
        return undefined
      }
      const subscription = BackHandler.addEventListener(
        "hardwareBackPress",
        () => {
          onClose()
          return true
        }
      )
      return () => subscription.remove()
    }, [onClose, visible])
  )

  return (
    <Modal
      animationType={reduceMotion ? "fade" : "slide"}
      onRequestClose={onClose}
      presentationStyle="pageSheet"
      visible={visible}
    >
      <SafeAreaView
        edges={["top", "left", "right", "bottom"]}
        style={{ backgroundColor: colors.page, flex: 1 }}
      >
        <ContentColumn style={{ flex: 1 }}>
          <View
            style={{
              alignItems: "center",
              borderBottomColor: colors.border,
              borderBottomWidth: 1,
              flexDirection: "row",
              gap: 12,
              paddingHorizontal: 20,
              paddingVertical: 10,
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
          {children}
        </ContentColumn>
      </SafeAreaView>
    </Modal>
  )
}

export function SheetSearch({
  onChangeText,
  placeholder,
  value,
}: {
  onChangeText: (value: string) => void
  placeholder: string
  value: string
}) {
  const { colors, fonts } = useTheme()

  return (
    <View
      style={{
        backgroundColor: colors.card,
        borderColor: colors.fieldBorder,
        borderRadius: 10,
        borderWidth: 1,
        marginHorizontal: 20,
        marginTop: 12,
        minHeight: 48,
        paddingHorizontal: 14,
      }}
    >
      <TextInput
        accessibilityLabel={placeholder}
        autoCapitalize="none"
        autoCorrect={false}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.muted}
        selectionColor={colors.accent}
        style={[styles.input, { color: colors.ink, fontFamily: fonts.body }]}
        value={value}
      />
    </View>
  )
}

export function SheetList({ children }: { children: ReactNode }) {
  return (
    <ScrollView
      automaticallyAdjustKeyboardInsets
      contentContainerStyle={{ gap: 14, padding: 20 }}
      keyboardShouldPersistTaps="handled"
    >
      {children}
    </ScrollView>
  )
}

export function SheetRow({
  label,
  meta,
  onPress,
  right,
  selected = false,
  subtitle,
}: {
  label: string
  meta?: string
  onPress: () => void
  right?: ReactNode
  selected?: boolean
  subtitle?: string
}) {
  const { colors } = useTheme()

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => ({
        alignItems: "center",
        backgroundColor: selected ? colors.accentSoft : "transparent",
        borderRadius: 10,
        flexDirection: "row",
        gap: 12,
        minHeight: 52,
        opacity: pressed ? 0.6 : 1,
        paddingHorizontal: 8,
        paddingVertical: 6,
      })}
    >
      {right}
      <View style={{ flex: 1 }}>
        <AppText variant="body">{label}</AppText>
        {subtitle ? (
          <AppText tone="muted" variant="caption">
            {subtitle}
          </AppText>
        ) : null}
      </View>
      {meta ? (
        <AppText tone="muted" variant="caption">
          {meta}
        </AppText>
      ) : null}
      {selected ? (
        <Ionicons color={colors.accent} name="checkmark-circle" size={20} />
      ) : null}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  input: {
    fontSize: 16,
    minHeight: 46,
    paddingVertical: 12,
  },
})
