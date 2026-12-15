import type { ConvertedAmount as ConvertedAmountValue } from "@chipin/core/conversion"
import {
  friendBalanceApproxParts,
  friendBalanceApproxSentence,
} from "@chipin/core/friend"
import { formatMoney } from "@chipin/core/money"
import type { StyleProp, TextStyle } from "react-native"
import { Money } from "@/components/money"
import { AppText } from "@/components/text"
import { approximateMoneyLabel, ratesSentence } from "@/lib/conversion"

/** "≈ $25.00": the mark and the amount, the amount on the mono face. */
export function ApproximateMoney({
  amountMinor,
  currency,
  label,
  style,
  variant = "caption",
}: {
  amountMinor: number
  currency: string
  label?: string
  style?: StyleProp<TextStyle>
  variant?: "caption" | "small"
}) {
  return (
    <AppText
      accessibilityLabel={label}
      style={style}
      tone="muted"
      variant={variant}
    >
      {"≈ "}
      <Money
        amountMinor={Math.abs(amountMinor)}
        currency={currency}
        tone="muted"
        variant={variant}
      />
    </AppText>
  )
}

export function ConvertedAmount({
  converted,
  direction,
  directionWords,
  style,
  variant = "caption",
}: {
  converted: ConvertedAmountValue | null | undefined
  direction?: "fragment" | "sentence"
  directionWords?: string
  style?: StyleProp<TextStyle>
  variant?: "caption" | "small"
}) {
  if (!converted) {
    return null
  }

  if (direction && converted.amountMinor !== 0) {
    const parts = friendBalanceApproxParts(converted, direction)
    return (
      <AppText
        accessibilityLabel={
          friendBalanceApproxSentence(converted, direction) +
          ". " +
          ratesSentence(converted.ratesDate)
        }
        style={style}
        tone="muted"
        variant={variant}
      >
        {parts.map((part, index) =>
          part.kind === "text" ? (
            // biome-ignore lint/suspicious/noArrayIndexKey: sentence parts are in a fixed order
            <AppText key={index} tone="muted" variant={variant}>
              {part.text}
            </AppText>
          ) : (
            <Money
              // biome-ignore lint/suspicious/noArrayIndexKey: sentence parts are in a fixed order
              key={index}
              amountMinor={part.amountMinor}
              currency={part.currency}
              tone={part.direction}
              variant={variant}
            />
          )
        )}
      </AppText>
    )
  }

  const magnitude = Math.abs(converted.amountMinor)

  if (directionWords && converted.amountMinor !== 0) {
    return (
      <AppText
        accessibilityLabel={
          `≈ ${directionWords} ` +
          formatMoney(magnitude, converted.currency) +
          ". " +
          ratesSentence(converted.ratesDate)
        }
        style={style}
        tone="muted"
        variant={variant}
      >
        {`≈ ${directionWords} `}
        <Money
          amountMinor={magnitude}
          currency={converted.currency}
          tone="muted"
          variant={variant}
        />
      </AppText>
    )
  }

  return (
    <ApproximateMoney
      amountMinor={magnitude}
      currency={converted.currency}
      label={approximateMoneyLabel(
        magnitude,
        converted.currency,
        converted.ratesDate
      )}
      style={style}
      variant={variant}
    />
  )
}
