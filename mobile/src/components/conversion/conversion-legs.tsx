import { View } from "react-native"

import { Avatar } from "@/components/avatar"
import { Divider } from "@/components/divider"
import { Money } from "@/components/money"
import { AppText } from "@/components/text"
import type { LegBody } from "@/generated/api/model"
import { conversionSourceText } from "@/lib/conversion"
import { displayName } from "@/lib/person"

export function ConversionLegs({
  legs,
  meId,
}: {
  legs: readonly LegBody[]
  meId: string
}) {
  return (
    <View>
      {legs.map((leg, index) => (
        <View key={leg.person.id}>
          {index > 0 ? <Divider /> : null}
          <View
            collapsable={false}
            style={{
              alignItems: "center",
              flexDirection: "row",
              gap: 12,
              paddingVertical: 10,
            }}
            testID="conversion-leg"
          >
            <Avatar
              id={leg.person.id}
              isPlaceholder={leg.person.is_placeholder}
              name={leg.person.name}
              size={30}
            />
            <View style={{ flex: 1, gap: 2 }}>
              <AppText numberOfLines={1} variant="small">
                {displayName(leg.person, meId)}
              </AppText>
              <AppText numberOfLines={1} tone="muted" variant="caption">
                {conversionSourceText(leg)}
              </AppText>
            </View>
            <View style={{ alignItems: "flex-end", gap: 2 }}>
              <AppText tone="muted" variant="caption">
                becomes
              </AppText>
              <Money
                amountMinor={leg.to.amount_minor}
                currency={leg.to.currency}
                variant="small"
              />
            </View>
          </View>
        </View>
      ))}
    </View>
  )
}
