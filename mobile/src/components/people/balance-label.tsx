import type { ViewStyle } from "react-native"
import { View } from "react-native"

import { Money } from "@/components/money"
import { SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"

const SENTENCE_WIDTH = 128
const LABEL_WIDTH = 70
const MONEY_WIDTH = 58

const twoLineFrame: ViewStyle = { alignItems: "flex-end", gap: 1 }

/**
 * A person's balance. Beside a name the label and the amount take one line
 * each, right-aligned, so the column stays narrow enough for the name to read
 * whole; under the name (narrow phone, big text) it is one sentence.
 */
export function BalanceLabel({
  amountMinor,
  currency,
  twoLine = false,
}: {
  amountMinor: number
  currency: string
  twoLine?: boolean
}) {
  if (amountMinor === 0) {
    return (
      <AppText numberOfLines={1} tone="muted" variant="small">
        Settled up
      </AppText>
    )
  }

  const owed = amountMinor > 0
  const money = (
    <Money
      amountMinor={Math.abs(amountMinor)}
      currency={currency}
      tone={owed ? "owed" : "owe"}
    />
  )

  if (!twoLine) {
    return (
      <AppText variant="small">
        <AppText tone="muted" variant="small">
          {owed ? "You are owed " : "You owe "}
        </AppText>
        {money}
      </AppText>
    )
  }

  return (
    <View style={twoLineFrame}>
      <AppText numberOfLines={1} tone="muted" variant="caption">
        {owed ? "You are owed" : "You owe"}
      </AppText>
      {money}
    </View>
  )
}

export function BalanceLabelSkeleton({
  twoLine = false,
}: {
  twoLine?: boolean
}) {
  if (!twoLine) {
    return <SkeletonText variant="small" width={SENTENCE_WIDTH} />
  }

  return (
    <View style={twoLineFrame}>
      <SkeletonText variant="caption" width={LABEL_WIDTH} />
      <SkeletonText variant="money" width={MONEY_WIDTH} />
    </View>
  )
}
