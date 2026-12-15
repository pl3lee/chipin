import { Ionicons } from "@expo/vector-icons"
import { Pressable, ScrollView, useWindowDimensions, View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"

import { BottomSheetModal } from "@/components/bottom-sheet-modal"
import { AppText } from "@/components/text"
import { useTheme } from "@/theme/use-theme"

export type ChoiceOption = {
  detail?: string
  label: string
  value: string
}

export function ChoiceSheet({
  onClose,
  onSelect,
  options,
  title,
  value,
  visible,
}: {
  onClose: () => void
  onSelect: (value: string) => void
  options: readonly ChoiceOption[]
  title: string
  value: string
  visible: boolean
}) {
  const { colors } = useTheme()
  const { height } = useWindowDimensions()

  return (
    <BottomSheetModal onClose={onClose} visible={visible}>
      <SafeAreaView
        edges={["bottom", "left", "right"]}
        style={{
          alignSelf: "center",
          backgroundColor: colors.page,
          borderTopLeftRadius: 18,
          borderTopRightRadius: 18,
          maxHeight: height * 0.7,
          maxWidth: 560,
          width: "100%",
        }}
      >
        <View style={{ gap: 12, padding: 20 }}>
          <View
            style={{
              alignItems: "center",
              flexDirection: "row",
              gap: 8,
              justifyContent: "space-between",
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

          <ScrollView contentContainerStyle={{ paddingBottom: 8 }}>
            <View
              style={{
                backgroundColor: colors.border,
                borderRadius: 12,
                gap: 1,
                overflow: "hidden",
              }}
            >
              {options.map((option) => {
                const selected = option.value === value

                return (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    key={option.value}
                    onPress={() => {
                      onSelect(option.value)
                      onClose()
                    }}
                    style={({ pressed }) => ({
                      alignItems: "center",
                      backgroundColor: colors.card,
                      flexDirection: "row",
                      gap: 10,
                      minHeight: 52,
                      opacity: pressed ? 0.6 : 1,
                      paddingHorizontal: 14,
                      paddingVertical: 10,
                    })}
                  >
                    <View style={{ flex: 1, gap: 2 }}>
                      <AppText numberOfLines={1} variant="body">
                        {option.label}
                      </AppText>
                      {option.detail ? (
                        <AppText tone="muted" variant="caption">
                          {option.detail}
                        </AppText>
                      ) : null}
                    </View>
                    {selected ? (
                      <Ionicons
                        color={colors.accent}
                        name="checkmark"
                        size={18}
                      />
                    ) : null}
                  </Pressable>
                )
              })}
            </View>
          </ScrollView>
        </View>
      </SafeAreaView>
    </BottomSheetModal>
  )
}
