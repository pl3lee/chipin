import { Ionicons } from "@expo/vector-icons"
import { useMemo, useState } from "react"
import { FlatList, Modal, Pressable, View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"

import { AppText } from "@/components/text"
import { TextField } from "@/components/text-field"
import {
  type CurrencyOption,
  currencyOption,
  searchCurrencies,
} from "@/lib/group-currency"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

export function CurrencyPicker({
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
  const options = useMemo(() => searchCurrencies(query), [query])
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
        <AppText variant="heading">{selected.code}</AppText>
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
                <AppText variant="title">{label}</AppText>
                <Pressable
                  accessibilityRole="button"
                  hitSlop={10}
                  onPress={close}
                  style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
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
                  No currency matches that.
                </AppText>
              ) : (
                <FlatList
                  data={options}
                  initialNumToRender={12}
                  keyboardShouldPersistTaps="handled"
                  keyExtractor={(option: CurrencyOption) => option.code}
                  renderItem={({ item }) => {
                    const active = item.code === value

                    return (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        onPress={() => {
                          onChange(item.code)
                          close()
                        }}
                        style={({ pressed }) => ({
                          alignItems: "center",
                          borderBottomColor: colors.border,
                          borderBottomWidth: 1,
                          flexDirection: "row",
                          gap: 10,
                          minHeight: 48,
                          opacity: pressed ? 0.6 : 1,
                        })}
                      >
                        <AppText style={{ width: 48 }} variant="mono">
                          {item.code}
                        </AppText>
                        <AppText
                          style={{ flex: 1 }}
                          tone="muted"
                          variant="small"
                        >
                          {item.label}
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
                  }}
                  style={{ maxHeight: 300 }}
                />
              )}
            </View>
          </SafeAreaView>
        </View>
      </Modal>
    </View>
  )
}
