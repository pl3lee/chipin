import { Ionicons } from "@expo/vector-icons"
import { useMemo, useState } from "react"
import { Modal, Pressable, ScrollView, View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"

import { AppText } from "@/components/text"
import { TextField } from "@/components/text-field"
import {
  CURRENCY_OPTIONS,
  type CurrencyOption,
  currencyOption,
} from "@/lib/currency-options"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

const matches = (query: string): readonly CurrencyOption[] => {
  const needle = query.trim().toLowerCase()
  if (needle === "") {
    return CURRENCY_OPTIONS
  }

  return CURRENCY_OPTIONS.filter(
    (option) =>
      option.code.toLowerCase().includes(needle) ||
      option.label.toLowerCase().includes(needle)
  )
}

export function CurrencyField({
  disabled = false,
  label = "Default currency",
  onChange,
  value,
}: {
  disabled?: boolean
  label?: string
  onChange: (code: string) => void
  value: string
}) {
  const { colors } = useTheme()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const options = useMemo(() => matches(query), [query])
  const selected = currencyOption(value)

  const close = () => {
    setOpen(false)
    setQuery("")
  }

  return (
    <View style={{ gap: 6 }}>
      <AppText tone="muted" variant="small">
        {label}
      </AppText>
      <Pressable
        accessibilityLabel={`${label}: ${selected.code} ${selected.label}`}
        accessibilityRole="button"
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={() => setOpen(true)}
        style={({ pressed }) => ({
          alignItems: "center",
          backgroundColor: colors.card,
          borderColor: colors.border,
          borderRadius: radii.control,
          borderWidth: 1,
          flexDirection: "row",
          gap: 10,
          minHeight: 50,
          opacity: pressed || disabled ? 0.65 : 1,
          paddingHorizontal: 14,
        })}
      >
        <AppText variant="mono">{selected.code}</AppText>
        <AppText style={{ flex: 1 }} tone="muted" variant="small">
          {selected.label}
        </AppText>
        <Ionicons color={colors.muted} name="chevron-expand" size={18} />
      </Pressable>

      <Modal
        animationType="slide"
        onRequestClose={close}
        transparent
        visible={open}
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
            onPress={close}
            style={{ flex: 1 }}
          />
          <SafeAreaView
            edges={["bottom", "left", "right"]}
            style={{
              backgroundColor: colors.page,
              borderTopLeftRadius: 18,
              borderTopRightRadius: 18,
              maxHeight: "80%",
            }}
          >
            <View style={{ gap: 14, padding: 20 }}>
              <View
                style={{
                  alignItems: "center",
                  flexDirection: "row",
                  gap: 8,
                  justifyContent: "space-between",
                }}
              >
                <AppText style={{ flex: 1 }} variant="title">
                  {label}
                </AppText>
                <Pressable
                  accessibilityRole="button"
                  hitSlop={10}
                  onPress={close}
                  style={({ pressed }) => ({
                    justifyContent: "center",
                    minHeight: 44,
                    opacity: pressed ? 0.6 : 1,
                  })}
                >
                  <AppText tone="accent" variant="heading">
                    Done
                  </AppText>
                </Pressable>
              </View>

              <TextField
                autoCapitalize="characters"
                label="Search currencies"
                onChangeText={setQuery}
                placeholder="USD, euro, franc"
                returnKeyType="search"
                value={query}
              />

              {options.length === 0 ? (
                <AppText tone="muted" variant="small">
                  No currency found.
                </AppText>
              ) : (
                <ScrollView
                  contentContainerStyle={{ paddingBottom: 8 }}
                  keyboardShouldPersistTaps="handled"
                >
                  <View
                    style={{
                      backgroundColor: colors.border,
                      borderRadius: 12,
                      gap: 1,
                      overflow: "hidden",
                    }}
                  >
                    {options.map((option) => {
                      const active = option.code === value

                      return (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityState={{ selected: active }}
                          key={option.code}
                          onPress={() => {
                            onChange(option.code)
                            close()
                          }}
                          style={({ pressed }) => ({
                            alignItems: "center",
                            backgroundColor: colors.card,
                            flexDirection: "row",
                            gap: 10,
                            minHeight: 52,
                            opacity: pressed ? 0.6 : 1,
                            paddingHorizontal: 14,
                          })}
                        >
                          <AppText style={{ width: 48 }} variant="mono">
                            {option.code}
                          </AppText>
                          <AppText
                            style={{ flex: 1 }}
                            tone="muted"
                            variant="small"
                          >
                            {option.label}
                          </AppText>
                          {active ? (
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
              )}
            </View>
          </SafeAreaView>
        </View>
      </Modal>
    </View>
  )
}
