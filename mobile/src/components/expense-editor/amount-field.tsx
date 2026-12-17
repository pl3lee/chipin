import { evaluateAmountExpression } from "@chipin/core/amount-expression"
import { currencySymbol, formatMoney, fromMinor } from "@chipin/core/money"
import { rateHintSwitchLabel } from "@chipin/core/rate-hint"
import { Ionicons } from "@expo/vector-icons"
import type { ComponentRef, RefObject } from "react"
import { Platform, Pressable, StyleSheet, TextInput, View } from "react-native"
import { CurrencyPicker } from "@/components/currency-picker"
import { Money } from "@/components/money"
import { AppText } from "@/components/text"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"
import type { RateHint } from "./use-rate-hint"

const EXPRESSION_PATTERN = /[+\-*/()]/

// Amounts accept arithmetic, and only the iOS numbers layout carries the
// operators. Android opens the decimal pad, the keyboard someone types a price
// with; an expression is still typed from a full keyboard.
const AMOUNT_KEYBOARD =
  Platform.OS === "ios" ? "numbers-and-punctuation" : "decimal-pad"

export const AMOUNT_FIELD_HEIGHT = 52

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
  onUseRateHint,
  inputRef,
  rateHint,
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
  onUseRateHint: () => void
  inputRef?: RefObject<ComponentRef<typeof TextInput> | null>
  rateHint: RateHint | null
}) {
  const { colors, fonts } = useTheme()
  const result = evaluateAmountExpression(amount, currency)
  const evaluated =
    !itemized && EXPRESSION_PATTERN.test(amount) && result.ok
      ? `= ${formatMoney(result.amountMinor, currency)}`
      : null
  const handleBlur = () => {
    onBlur?.()
    if (itemized) {
      return
    }
    const evaluatedAmount = evaluateAmountExpression(amount, currency)
    if (!evaluatedAmount.ok) {
      return
    }
    const formatted = fromMinor(evaluatedAmount.amountMinor, currency)
    if (formatted !== amount) {
      onAmountChange(formatted)
    }
  }

  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: "row", gap: 10 }}>
        <View
          style={{
            backgroundColor: itemized ? colors.cardAlt : colors.card,
            borderColor: error ? colors.owe : colors.fieldBorder,
            borderRadius: radii.control,
            borderWidth: 1,
            flex: 1,
            justifyContent: "center",
            minHeight: AMOUNT_FIELD_HEIGHT,
            paddingHorizontal: 14,
          }}
        >
          <View style={{ alignItems: "center", flexDirection: "row", gap: 6 }}>
            {itemized ? null : (
              <AppText
                style={{ fontFamily: fonts.mono, fontSize: 20 }}
                tone="muted"
              >
                {currencySymbol(currency)}
              </AppText>
            )}
            <TextInput
              accessibilityLabel={`Amount in ${currency}`}
              editable={!itemized}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType={AMOUNT_KEYBOARD}
              onBlur={handleBlur}
              onChangeText={onAmountChange}
              onFocus={onFocus}
              ref={inputRef}
              placeholder="0.00"
              placeholderTextColor={colors.muted}
              selectionColor={colors.accent}
              style={[
                styles.input,
                {
                  color: itemized ? colors.muted : colors.ink,
                  flex: 1,
                  fontFamily: fonts.mono,
                },
              ]}
              value={
                itemized ? formatMoney(itemizedTotalMinor, currency) : amount
              }
            />
          </View>
        </View>
        <CurrencyPicker compact onChange={onCurrencyChange} value={currency} />
      </View>
      {error ? (
        <View style={{ alignItems: "center", flexDirection: "row", gap: 6 }}>
          <Ionicons color={colors.owe} name="alert-circle" size={14} />
          <AppText tone="owe" variant="caption">
            {error}
          </AppText>
        </View>
      ) : null}
      {!error && evaluated ? (
        <AppText tone="muted" variant="caption">
          {evaluated}
        </AppText>
      ) : null}
      {rateHint ? (
        <Pressable
          accessibilityLabel={rateHintSwitchLabel(
            rateHint.convertedMinor,
            rateHint.targetCurrency
          )}
          accessibilityRole="button"
          hitSlop={8}
          onPress={onUseRateHint}
          style={({ pressed }) => ({
            justifyContent: "center",
            minHeight: 44,
            opacity: pressed ? 0.6 : 1,
          })}
        >
          <AppText tone="muted" variant="caption">
            {"Use "}
            <Money
              amountMinor={rateHint.convertedMinor}
              currency={rateHint.targetCurrency}
              tone="muted"
              variant="caption"
            />
            {` in ${rateHint.targetCurrency}`}
          </AppText>
        </Pressable>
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
