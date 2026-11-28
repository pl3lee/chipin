import { useState } from "react"
import { Pressable } from "react-native"

import { AppText } from "@/components/text"
import { CURRENCY_OPTIONS } from "@/lib/currency-options"
import { useTheme } from "@/theme/use-theme"

import { EditorSheet, SheetList, SheetRow, SheetSearch } from "./sheet"

export function CurrencyPicker({
  currency,
  onChange,
}: {
  currency: string
  onChange: (currency: string) => void
}) {
  const { colors } = useTheme()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")

  const lower = query.trim().toLowerCase()
  const options = CURRENCY_OPTIONS.filter(
    (option) =>
      lower === "" ||
      option.code.toLowerCase().includes(lower) ||
      option.label.toLowerCase().includes(lower)
  )

  return (
    <>
      <Pressable
        accessibilityLabel={`Currency: ${currency}`}
        accessibilityRole="button"
        onPress={() => setOpen(true)}
        style={({ pressed }) => ({
          alignItems: "center",
          backgroundColor: colors.card,
          borderColor: colors.border,
          borderRadius: 10,
          borderWidth: 1,
          justifyContent: "center",
          minHeight: 52,
          opacity: pressed ? 0.6 : 1,
          paddingHorizontal: 12,
        })}
      >
        <AppText variant="mono">{currency}</AppText>
      </Pressable>
      <EditorSheet
        onClose={() => setOpen(false)}
        title="Currency"
        visible={open}
      >
        <SheetSearch
          onChangeText={setQuery}
          placeholder="Search currencies"
          value={query}
        />
        <SheetList>
          {options.map((option) => (
            <SheetRow
              key={option.code}
              label={option.code}
              meta={option.label}
              onPress={() => {
                onChange(option.code)
                setOpen(false)
              }}
              selected={option.code === currency}
            />
          ))}
          {options.length === 0 ? (
            <AppText tone="muted" variant="small">
              {`No currency matches ${query}.`}
            </AppText>
          ) : null}
        </SheetList>
      </EditorSheet>
    </>
  )
}
