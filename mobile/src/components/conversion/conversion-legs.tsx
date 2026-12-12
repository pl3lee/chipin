import type { LegBody } from "@chipin/core/generated/model"
import { displayName } from "@chipin/core/person"
import type { ViewStyle } from "react-native"
import { View } from "react-native"
import { Avatar } from "@/components/avatar"
import { Divider } from "@/components/divider"
import { Money } from "@/components/money"
import { SkeletonCircle, SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { conversionSourceText } from "@/lib/conversion"

const LEG_ROW: ViewStyle = {
  alignItems: "center",
  flexDirection: "row",
  gap: 12,
  paddingVertical: 10,
}
const AVATAR_SIZE = 30
const TEXT_GAP = 2

export function ConversionLegs({
  legs,
  meId,
}: {
  legs: readonly LegBody[]
  meId: string
}) {
  return (
    <View>
      {legs.map((leg, index) => {
        const mine = leg.person.id === meId
        const sign =
          leg.to.amount_minor > 0
            ? "owed"
            : leg.to.amount_minor < 0
              ? "owe"
              : "muted"

        return (
          <View key={leg.person.id}>
            {index > 0 ? <Divider /> : null}
            <View collapsable={false} style={LEG_ROW} testID="conversion-leg">
              <Avatar
                id={leg.person.id}
                isPlaceholder={leg.person.is_placeholder}
                name={leg.person.name}
                size={AVATAR_SIZE}
              />
              <View style={{ flex: 1, gap: TEXT_GAP }}>
                <AppText numberOfLines={1} variant="small">
                  {displayName(leg.person, meId)}
                </AppText>
                <AppText
                  accessibilityLabel={conversionSourceText(leg)}
                  numberOfLines={1}
                  tone="muted"
                  variant="caption"
                >
                  {(leg.from ?? []).map((money, position) => (
                    <AppText
                      key={money.currency}
                      tone="muted"
                      variant="caption"
                    >
                      {position > 0 ? " · " : ""}
                      <Money
                        amountMinor={money.amount_minor}
                        currency={money.currency}
                        tone="muted"
                        variant="caption"
                      />
                    </AppText>
                  ))}
                </AppText>
              </View>
              <View style={{ alignItems: "flex-end", gap: TEXT_GAP }}>
                <AppText tone="muted" variant="caption">
                  becomes
                </AppText>
                <Money
                  amountMinor={leg.to.amount_minor}
                  currency={leg.to.currency}
                  tone={mine ? sign : "ink"}
                  variant="small"
                />
              </View>
            </View>
          </View>
        )
      })}
    </View>
  )
}

export function ConversionLegsSkeleton({ legs = 2 }: { legs?: number }) {
  return (
    <View>
      {Array.from({ length: legs }, (_, line) => line).map((line) => (
        <View key={`conversion-leg-skeleton-${line}`}>
          {line > 0 ? <Divider /> : null}
          <View style={LEG_ROW}>
            <SkeletonCircle size={AVATAR_SIZE} />
            <View style={{ flex: 1, gap: TEXT_GAP }}>
              <SkeletonText variant="small" width="45%" />
              <SkeletonText variant="caption" width="60%" />
            </View>
            <View style={{ alignItems: "flex-end", gap: TEXT_GAP }}>
              <SkeletonText variant="caption" width={52} />
              <SkeletonText variant="small" width={64} />
            </View>
          </View>
        </View>
      ))}
    </View>
  )
}
