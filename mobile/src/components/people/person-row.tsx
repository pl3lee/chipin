import { toConvertedAmount } from "@chipin/core/conversion"
import type {
  ConvertedBalancesBody,
  MoneyBody,
  Person,
} from "@chipin/core/generated/model"
import type { ViewStyle } from "react-native"
import { Pressable, View } from "react-native"
import { Avatar } from "@/components/avatar"
import { ConvertedAmount } from "@/components/conversion/converted-amount"
import { SkeletonCircle, SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"

import { useStackedRows } from "@/theme/layout"

import { BalanceLabel, BalanceLabelSkeleton } from "./balance-label"

const AVATAR_SIZE = 40
const TEXT_GAP = 3
const AMOUNTS_GAP = 2

const rowFrame = (stacked: boolean): ViewStyle => ({
  alignItems: stacked ? "flex-start" : "center",
  flexDirection: "row",
  gap: 12,
  paddingHorizontal: 14,
  paddingVertical: 12,
})

const amountsFrame = (stacked: boolean): ViewStyle => ({
  alignItems: stacked ? "flex-start" : "flex-end",
  flexShrink: 1,
  gap: AMOUNTS_GAP,
  maxWidth: stacked ? "100%" : "52%",
})

export function PersonRow({
  balances,
  converted,
  email,
  onPress,
  person,
}: {
  balances: readonly MoneyBody[]
  converted?: ConvertedBalancesBody | null
  email: string | null
  onPress: () => void
  person: Person
}) {
  const stacked = useStackedRows()

  const amounts = (
    <View style={amountsFrame(stacked)}>
      {balances.length === 0 ? (
        <AppText numberOfLines={1} tone="muted" variant="small">
          Settled up
        </AppText>
      ) : (
        balances.map((balance) => (
          <BalanceLabel
            amountMinor={balance.amount_minor}
            currency={balance.currency}
            key={balance.currency}
            twoLine={!stacked}
          />
        ))
      )}
      <ConvertedAmount converted={toConvertedAmount(converted)} />
    </View>
  )

  return (
    <Pressable
      accessibilityHint="Opens this person"
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({
        ...rowFrame(stacked),
        opacity: pressed ? 0.65 : 1,
      })}
      testID="friend-row"
    >
      <Avatar
        id={person.id}
        isPlaceholder={person.is_placeholder}
        name={person.name}
        size={AVATAR_SIZE}
      />
      <View style={{ flex: 1, gap: TEXT_GAP }}>
        <AppText numberOfLines={stacked ? 2 : 1} variant="heading">
          {person.name.trim() || "Someone"}
        </AppText>
        <AppText numberOfLines={1} tone="muted" variant="caption">
          {email ?? "Not signed up yet"}
        </AppText>
        {stacked ? <View style={{ paddingTop: 2 }}>{amounts}</View> : null}
      </View>
      {stacked ? null : amounts}
    </Pressable>
  )
}

export function PersonRowSkeleton() {
  const stacked = useStackedRows()

  const amounts = (
    <View style={amountsFrame(stacked)}>
      <BalanceLabelSkeleton twoLine={!stacked} />
    </View>
  )

  return (
    <View style={rowFrame(stacked)}>
      <SkeletonCircle size={AVATAR_SIZE} />
      <View style={{ flex: 1, gap: TEXT_GAP }}>
        <SkeletonText variant="heading" width="45%" />
        <SkeletonText variant="caption" width="60%" />
        {stacked ? <View style={{ paddingTop: 2 }}>{amounts}</View> : null}
      </View>
      {stacked ? null : amounts}
    </View>
  )
}
