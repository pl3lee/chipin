import { Ionicons } from "@expo/vector-icons"
import { useMemo, useState } from "react"
import { Pressable, View } from "react-native"

import { Sheet } from "@/components/people/sheet"
import { SkeletonBlock, SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { TextField } from "@/components/text-field"
import {
  type CurrencyOption,
  currencyOption,
  searchCurrencies,
} from "@/lib/currencies"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

const CURRENCY_ROW_HEIGHT = 50
const COMPACT_ROW_HEIGHT = 52

export function CurrencyPicker({
  compact = false,
  disabled = false,
  label = "Default currency",
  onChange,
  value,
}: {
  compact?: boolean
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
  const title = compact ? "Currency" : label

  const close = () => {
    setOpen(false)
    setQuery("")
  }

  return (
    <View style={{ gap: 6 }}>
      {compact ? null : (
        <AppText tone="muted" variant="small">
          {label}
        </AppText>
      )}
      <Pressable
        accessibilityLabel={`${title}: ${selected.code} ${selected.label}`}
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
          gap: compact ? 6 : 10,
          justifyContent: compact ? "center" : undefined,
          minHeight: compact ? COMPACT_ROW_HEIGHT : CURRENCY_ROW_HEIGHT,
          opacity: pressed || disabled ? 0.65 : 1,
          paddingHorizontal: compact ? 12 : 14,
        })}
      >
        <AppText variant="mono">{selected.code}</AppText>
        {compact ? null : (
          <AppText style={{ flex: 1 }} tone="muted" variant="small">
            {selected.label}
          </AppText>
        )}
        <Ionicons
          color={colors.muted}
          name={compact ? "chevron-down" : "chevron-expand"}
          size={compact ? 16 : 18}
        />
      </Pressable>

      <Sheet onClose={close} title={title} visible={open}>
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
          <View
            style={{
              backgroundColor: colors.border,
              borderRadius: 12,
              gap: 1,
              overflow: "hidden",
            }}
          >
            {options.map((option: CurrencyOption) => {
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
                    backgroundColor: active ? colors.accentSoft : colors.card,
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
                  <AppText style={{ flex: 1 }} tone="muted" variant="small">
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
        )}
      </Sheet>
    </View>
  )
}

export function CurrencyPickerSkeleton({
  compact = false,
}: {
  compact?: boolean
}) {
  return (
    <View style={{ gap: 6 }}>
      {compact ? null : <SkeletonText variant="small" width={90} />}
      <SkeletonBlock
        height={compact ? COMPACT_ROW_HEIGHT : CURRENCY_ROW_HEIGHT}
        radius={radii.control}
      />
    </View>
  )
}
