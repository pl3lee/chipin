import { toConvertedAmount } from "@chipin/core/conversion"
import { BALANCE_STATUS_SETTLED_UP } from "@chipin/core/friend"
import type {
  ConvertedBalancesBody,
  MoneyBody,
  Person,
} from "@chipin/core/generated/model"
import type { ViewStyle } from "react-native"
import { Pressable, useWindowDimensions, View } from "react-native"
import { Avatar } from "@/components/avatar"
import { ConvertedAmount } from "@/components/conversion/converted-amount"
import { SkeletonCircle, SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"

import { BalanceLabelSkeleton } from "./balance-label"
import { OriginalBalanceGroups } from "./original-balance-groups"

const AVATAR_SIZE = 40
const TEXT_GAP = 3
const AMOUNTS_GAP = 2
const STACKED_WIDTH = 600
const LARGE_FONT_SCALE = 1.15

function useFriendRowStacked(): boolean {
  const { fontScale, width } = useWindowDimensions()
  return width < STACKED_WIDTH || fontScale > LARGE_FONT_SCALE
}

const rowFrame: ViewStyle = {
  alignItems: "flex-start",
  flexDirection: "row",
  gap: 12,
  paddingHorizontal: 14,
  paddingVertical: 12,
}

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
  const stacked = useFriendRowStacked()

  const amounts = (
    <View style={amountsFrame(stacked)}>
      {balances.length === 0 ? (
        <AppText numberOfLines={1} tone="muted" variant="small">
          {BALANCE_STATUS_SETTLED_UP}
        </AppText>
      ) : (
        <OriginalBalanceGroups balances={balances} />
      )}
      <ConvertedAmount converted={toConvertedAmount(converted)} estimatedNet />
    </View>
  )

  return (
    <Pressable
      accessibilityHint="Opens this person"
      collapsable={false}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({
        ...rowFrame,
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
        {email ? (
          <AppText numberOfLines={1} tone="muted" variant="caption">
            {email}
          </AppText>
        ) : null}
        {stacked ? <View style={{ paddingTop: 2 }}>{amounts}</View> : null}
      </View>
      {stacked ? null : amounts}
    </Pressable>
  )
}

export function PersonRowSkeleton() {
  const stacked = useFriendRowStacked()

  const amounts = (
    <View style={amountsFrame(stacked)}>
      <BalanceLabelSkeleton />
    </View>
  )

  return (
    <View style={rowFrame}>
      <SkeletonCircle size={AVATAR_SIZE} />
      <View style={{ flex: 1, gap: TEXT_GAP }}>
        <SkeletonText variant="heading" width="45%" />
        <SkeletonText variant="caption" width="35%" />
        {stacked ? <View style={{ paddingTop: 2 }}>{amounts}</View> : null}
      </View>
      {stacked ? null : amounts}
    </View>
  )
}
