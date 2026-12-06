import { Pressable, View } from "react-native"

import { Avatar } from "@/components/avatar"
import { ConvertedAmount } from "@/components/conversion/converted-amount"
import { AppText } from "@/components/text"
import type {
  ConvertedBalancesBody,
  MoneyBody,
  Person,
} from "@/generated/api/model"

import { useStackedRows } from "@/theme/layout"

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
  const stacked = useStackedRows()

  const amounts = (
    <View
      style={{
        alignItems: stacked ? "flex-start" : "flex-end",
        flexShrink: 1,
        gap: 2,
        maxWidth: stacked ? "100%" : "52%",
      }}
    >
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
      <ConvertedAmount converted={converted} />
    </View>
  )

  return (
    <Pressable
      accessibilityHint="Opens this person"
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({
        alignItems: stacked ? "flex-start" : "center",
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
