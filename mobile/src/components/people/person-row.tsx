import { Pressable, useWindowDimensions, View } from "react-native"

import { Avatar } from "@/components/avatar"
import { ConvertedAmount } from "@/components/conversion/converted-amount"
import { AppText } from "@/components/text"
import type {
  ConvertedBalancesBody,
  MoneyBody,
  Person,
} from "@/generated/api/model"

import { BalanceLabel } from "./balance-label"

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
  const { fontScale, width } = useWindowDimensions()
  const stacked = width <= 380 || fontScale > 1.15

  const amounts = (
    <View
      style={{
        alignItems: stacked ? "flex-start" : "flex-end",
        flexShrink: 1,
        gap: 2,
        maxWidth: stacked ? "100%" : "46%",
      }}
    >
      {balances.length === 0 ? (
        <AppText numberOfLines={1} tone="muted" variant="small">
          settled up
        </AppText>
      ) : (
        balances.map((balance) => (
          <BalanceLabel
            amountMinor={balance.amount_minor}
            currency={balance.currency}
            key={balance.currency}
          />
        ))
      )}
      <ConvertedAmount converted={converted} />
    </View>
  )

  return (
    <Pressable
      accessibilityHint="Opens this person"
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({
        alignItems: "center",
        flexDirection: "row",
        gap: 12,
        opacity: pressed ? 0.65 : 1,
        paddingHorizontal: 14,
        paddingVertical: 12,
      })}
      testID="friend-row"
    >
      <Avatar
        id={person.id}
        isPlaceholder={person.is_placeholder}
        name={person.name}
      />
      <View style={{ flex: 1, gap: 3 }}>
        <AppText numberOfLines={2} variant="heading">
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
