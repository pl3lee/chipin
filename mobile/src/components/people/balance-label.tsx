import {
  BALANCE_STATUS_SETTLED_UP,
  BALANCE_STATUS_YOU_ARE_OWED,
  BALANCE_STATUS_YOU_OWE,
} from "@chipin/core/friend"
import { View } from "react-native"

import { Money } from "@/components/money"
import { SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"

const SENTENCE_WIDTH = 128
const LABEL_WIDTH = 70
const MONEY_WIDTH = 58

export function BalanceLabel({
  amountMinor,
  currency,
}: {
  amountMinor: number
  currency: string
  twoLine?: boolean
}) {
  if (amountMinor === 0) {
    return (
      <AppText numberOfLines={1} tone="muted" variant="small">
        {BALANCE_STATUS_SETTLED_UP}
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

  return (
    <AppText variant="small">
      <AppText tone="muted" variant="small">
        {owed
          ? `${BALANCE_STATUS_YOU_ARE_OWED} `
          : `${BALANCE_STATUS_YOU_OWE} `}
      </AppText>
      {money}
    </AppText>
  )
}

export function BalanceLabelSkeleton({
  twoLine = false,
}: {
  twoLine?: boolean
}) {
  if (twoLine) {
    return (
      <View style={{ alignItems: "flex-end", gap: 1 }}>
        <SkeletonText variant="caption" width={LABEL_WIDTH} />
        <SkeletonText variant="money" width={MONEY_WIDTH} />
      </View>
    )
  }

  return <SkeletonText variant="small" width={SENTENCE_WIDTH} />
}
