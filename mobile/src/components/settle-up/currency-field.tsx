import { Ionicons } from "@expo/vector-icons"
import { useState } from "react"
import { Pressable, View } from "react-native"

import { Sheet } from "@/components/people/sheet"
import { AppText } from "@/components/text"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

const CURRENCY_OPTIONS: readonly { code: string; label: string }[] = [
  { code: "USD", label: "US Dollar" },
  { code: "EUR", label: "Euro" },
  { code: "GBP", label: "British Pound" },
  { code: "CAD", label: "Canadian Dollar" },
  { code: "AUD", label: "Australian Dollar" },
  { code: "NZD", label: "New Zealand Dollar" },
  { code: "JPY", label: "Japanese Yen" },
  { code: "CHF", label: "Swiss Franc" },
  { code: "SEK", label: "Swedish Krona" },
  { code: "NOK", label: "Norwegian Krone" },
  { code: "DKK", label: "Danish Krone" },
  { code: "PLN", label: "Polish Zloty" },
  { code: "CZK", label: "Czech Koruna" },
  { code: "HUF", label: "Hungarian Forint" },
  { code: "RON", label: "Romanian Leu" },
  { code: "BGN", label: "Bulgarian Lev" },
  { code: "TRY", label: "Turkish Lira" },
  { code: "ZAR", label: "South African Rand" },
  { code: "MXN", label: "Mexican Peso" },
  { code: "BRL", label: "Brazilian Real" },
  { code: "ARS", label: "Argentine Peso" },
  { code: "CLP", label: "Chilean Peso" },
  { code: "COP", label: "Colombian Peso" },
  { code: "PEN", label: "Peruvian Sol" },
  { code: "INR", label: "Indian Rupee" },
  { code: "SGD", label: "Singapore Dollar" },
  { code: "HKD", label: "Hong Kong Dollar" },
  { code: "CNY", label: "Chinese Yuan" },
  { code: "KRW", label: "South Korean Won" },
  { code: "THB", label: "Thai Baht" },
  { code: "VND", label: "Vietnamese Dong" },
  { code: "IDR", label: "Indonesian Rupiah" },
  { code: "MYR", label: "Malaysian Ringgit" },
  { code: "PHP", label: "Philippine Peso" },
  { code: "AED", label: "UAE Dirham" },
  { code: "SAR", label: "Saudi Riyal" },
  { code: "ILS", label: "Israeli New Shekel" },
  { code: "EGP", label: "Egyptian Pound" },
  { code: "KES", label: "Kenyan Shilling" },
  { code: "NGN", label: "Nigerian Naira" },
  { code: "KWD", label: "Kuwaiti Dinar" },
  { code: "BHD", label: "Bahraini Dinar" },
  { code: "JOD", label: "Jordanian Dinar" },
  { code: "OMR", label: "Omani Rial" },
  { code: "TND", label: "Tunisian Dinar" },
]

export function CurrencyField({
  onChange,
  value,
}: {
  onChange: (code: string) => void
  value: string
}) {
  const { colors } = useTheme()
  const [open, setOpen] = useState(false)
  const selected = CURRENCY_OPTIONS.find((option) => option.code === value)

  return (
    <>
      <Pressable
        accessibilityLabel={`Currency, ${value}`}
        accessibilityRole="button"
        onPress={() => setOpen(true)}
        style={({ pressed }) => ({
          alignItems: "center",
          backgroundColor: colors.card,
          borderColor: colors.border,
          borderRadius: radii.control,
          borderWidth: 1,
          flexDirection: "row",
          gap: 6,
          minHeight: 50,
          opacity: pressed ? 0.65 : 1,
          paddingHorizontal: 12,
        })}
      >
        <AppText style={{ flex: 1 }} variant="mono">
          {value}
        </AppText>
        <Ionicons color={colors.muted} name="chevron-down" size={16} />
      </Pressable>
      <Sheet onClose={() => setOpen(false)} title="Currency" visible={open}>
        <AppText tone="muted" variant="small">
          {selected ? selected.label : value}
        </AppText>
        <View>
          {CURRENCY_OPTIONS.map((option) => (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: option.code === value }}
              key={option.code}
              onPress={() => {
                onChange(option.code)
                setOpen(false)
              }}
              style={({ pressed }) => ({
                alignItems: "center",
                borderBottomColor: colors.border,
                borderBottomWidth: 1,
                flexDirection: "row",
                gap: 12,
                minHeight: 48,
                opacity: pressed ? 0.6 : 1,
              })}
            >
              <AppText style={{ width: 52 }} variant="mono">
                {option.code}
              </AppText>
              <AppText style={{ flex: 1 }} variant="small">
                {option.label}
              </AppText>
              {option.code === value ? (
                <Ionicons color={colors.accent} name="checkmark" size={18} />
              ) : null}
            </Pressable>
          ))}
        </View>
      </Sheet>
    </>
  )
}
