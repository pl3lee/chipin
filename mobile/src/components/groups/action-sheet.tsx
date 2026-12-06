import { useRef } from "react"
import { Modal, Platform, Pressable, View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"

import { AppText } from "@/components/text"
import { createSheetPresses } from "@/lib/sheet-presses"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

export type ActionSheetAction = {
  destructive?: boolean
  label: string
  onPress: () => void
}

export function ActionSheet({
  actions,
  onClose,
  title,
  visible,
}: {
  actions: readonly ActionSheetAction[]
  onClose: () => void
  title?: string
  visible: boolean
}) {
  const { colors } = useTheme()
  const presses = useRef(createSheetPresses(Platform.OS))

  return (
    <Modal
      animationType="fade"
      onDismiss={presses.current.dismissed}
      onRequestClose={onClose}
      transparent
      visible={visible}
    >
      <View style={{ backgroundColor: colors.overlay, flex: 1 }}>
        <Pressable
          accessibilityLabel="Close"
          accessibilityRole="button"
          onPress={onClose}
          style={{ flex: 1 }}
        />
        <SafeAreaView
          edges={["bottom", "left", "right"]}
          style={{
            alignSelf: "center",
            backgroundColor: colors.page,
            maxWidth: 560,
            width: "100%",
          }}
        >
          <View style={{ gap: 8, padding: 16 }}>
            {title ? (
              <AppText
                tone="muted"
                style={{ textAlign: "center" }}
                variant="small"
              >
                {title}
              </AppText>
            ) : null}
            <View
              style={{
                backgroundColor: colors.card,
                borderColor: colors.border,
                borderRadius: radii.card,
                borderWidth: 1,
                overflow: "hidden",
              }}
            >
              {actions.map((action, index) => (
                <View key={action.label}>
                  {index > 0 ? (
                    <View
                      style={{ backgroundColor: colors.border, height: 1 }}
                    />
                  ) : null}
                  <Pressable
                    accessibilityRole="button"
                    onPress={() =>
                      presses.current.press(action.onPress, onClose)
                    }
                    style={({ pressed }) => ({
                      justifyContent: "center",
                      minHeight: 52,
                      paddingHorizontal: 16,
                      opacity: pressed ? 0.6 : 1,
                    })}
                  >
                    <AppText
                      tone={action.destructive ? "owe" : "ink"}
                      variant="body"
                    >
                      {action.label}
                    </AppText>
                  </Pressable>
                </View>
              ))}
            </View>
            <Pressable
              accessibilityRole="button"
              onPress={onClose}
              style={({ pressed }) => ({
                alignItems: "center",
                backgroundColor: colors.card,
                borderColor: colors.border,
                borderRadius: radii.card,
                borderWidth: 1,
                justifyContent: "center",
                minHeight: 52,
                opacity: pressed ? 0.6 : 1,
              })}
            >
              <AppText variant="heading">Cancel</AppText>
            </Pressable>
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  )
}
