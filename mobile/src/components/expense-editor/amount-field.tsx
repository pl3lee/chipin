import { Platform, StyleSheet, TextInput, View } from "react-native"

import { CurrencyPicker } from "@/components/currency-picker"
import { AppText } from "@/components/text"
import { evaluateAmountExpression } from "@/lib/amount-expression"
import { formatMoney } from "@/lib/money"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

const EXPRESSION_PATTERN = /[+\-*/()]/

// Amounts accept arithmetic, and only the iOS numbers layout carries the
// operators. Android opens the decimal pad, the keyboard someone types a price
// with; an expression is still typed from a full keyboard.
const AMOUNT_KEYBOARD =
  Platform.OS === "ios" ? "numbers-and-punctuation" : "decimal-pad"

export function AmountField({
  amount,
  currency,
  error,
  itemized,
  itemizedTotalMinor,
  onAmountChange,
  onBlur,
  onCurrencyChange,
  onFocus,
}: {
  amount: string
  currency: string
  error?: string | null
  itemized: boolean
  itemizedTotalMinor: number
  onAmountChange: (value: string) => void
  onBlur?: () => void
  onCurrencyChange: (currency: string) => void
  onFocus?: () => void
}) {
  const { colors, fonts } = useTheme()
  const result = evaluateAmountExpression(amount, currency)
  const evaluated =
    !itemized && EXPRESSION_PATTERN.test(amount) && result.ok
      ? `= ${formatMoney(result.amountMinor, currency)}`
      : null

  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: "row", gap: 10 }}>
        <View
          style={{
            backgroundColor: itemized ? colors.cardAlt : colors.card,
            borderColor: error ? colors.owe : colors.border,
            borderRadius: radii.control,
            borderWidth: 1,
            flex: 1,
            justifyContent: "center",
            minHeight: 52,
            paddingHorizontal: 14,
          }}
        >
          <TextInput
            accessibilityLabel={`Amount in ${currency}`}
            editable={!itemized}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType={AMOUNT_KEYBOARD}
            onBlur={onBlur}
            onChangeText={onAmountChange}
            onFocus={onFocus}
            placeholder="0.00"
            placeholderTextColor={colors.muted}
            selectionColor={colors.accent}
            style={[
              styles.input,
              {
                color: itemized ? colors.muted : colors.ink,
                fontFamily: fonts.mono,
              },
            ]}
            value={
              itemized ? formatMoney(itemizedTotalMinor, currency) : amount
            }
          />
        </View>
        <CurrencyPicker compact onChange={onCurrencyChange} value={currency} />
      </View>
      {error ? (
        <AppText tone="owe" variant="caption">
          {error}
        </AppText>
      ) : evaluated ? (
        <AppText tone="muted" variant="caption">
          {evaluated}
        </AppText>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  input: {
    fontSize: 20,
    minHeight: 48,
    paddingVertical: 10,
  },
})
