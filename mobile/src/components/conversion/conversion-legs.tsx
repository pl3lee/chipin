import {
  type ConversionLegAmount,
  type ConversionLegScope,
  conversionDirectionLabels,
  conversionLegText,
  visibleConversionLegs,
} from "@chipin/core/conversion"
import type { LegBody } from "@chipin/core/generated/model"
import { Ionicons } from "@expo/vector-icons"
import { View } from "react-native"
import { Avatar } from "@/components/avatar"
import { Money } from "@/components/money"
import { SkeletonBlock, SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

const AVATAR_SIZE = 30
const CARD_GAP = 12
const TEXT_GAP = 2

const historicalDirectionLabels = {
  owe: "owed",
  owed: "was owed",
  settled: "settled up",
}

const toneFor = (mine: boolean, part: ConversionLegAmount) =>
  part.direction === "settled" ? "muted" : mine ? part.direction : "ink"

function LegAmount({
  mine,
  part,
}: {
  mine: boolean
  part: ConversionLegAmount
}) {
  return (
    <Money
      amountMinor={part.amountMinor}
      currency={part.currency}
      tone={toneFor(mine, part)}
      variant="small"
    />
  )
}

export function ConversionLegs({
  detail = false,
  legs,
  meId,
  scope,
}: {
  detail?: boolean
  legs: readonly LegBody[]
  meId: string
  scope: ConversionLegScope
}) {
  const { colors } = useTheme()
  const visibleLegs = visibleConversionLegs(legs, meId, scope)
  const directOther =
    scope.kind === "direct"
      ? legs.find((leg) => leg.person.id !== meId)?.person
      : undefined

  return (
    <View style={{ gap: CARD_GAP }}>
      {visibleLegs.map((leg) => {
        const text = conversionLegText(leg, meId, scope, detail)
        const mine = leg.person.id === meId
        return (
          <View
            collapsable={false}
            key={leg.person.id}
            style={{
              borderColor: colors.border,
              borderRadius: radii.card,
              borderWidth: 1,
              gap: 10,
              padding: 14,
            }}
            testID="conversion-leg"
          >
            <View
              style={{ alignItems: "center", flexDirection: "row", gap: 10 }}
            >
              <Avatar
                id={(directOther ?? leg.person).id}
                isPlaceholder={(directOther ?? leg.person).is_placeholder}
                name={(directOther ?? leg.person).name}
                size={AVATAR_SIZE}
              />
              <AppText style={{ flex: 1 }} variant="heading">
                {text.title}
              </AppText>
            </View>
            <View
              style={{
                alignItems: "flex-start",
                flexDirection: "row",
                gap: 10,
              }}
            >
              <View style={{ flex: 1, gap: TEXT_GAP }}>
                <AppText tone="muted" variant="caption">
                  {detail ? "Original amounts" : "Now"}
                </AppText>
                {text.now.map((part) => (
                  <View
                    key={part.currency}
                    style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}
                  >
                    <AppText tone="muted" variant="small">
                      {detail
                        ? historicalDirectionLabels[part.direction]
                        : conversionDirectionLabels[part.direction]}
                    </AppText>
                    <LegAmount mine={mine} part={part} />
                  </View>
                ))}
              </View>
              <Ionicons
                color={colors.muted}
                name="arrow-forward"
                size={18}
                style={{ marginTop: 18 }}
              />
              <View style={{ flex: 1, gap: TEXT_GAP }}>
                <AppText tone="muted" variant="caption">
                  {detail ? "Converted amount" : "After converting"}
                </AppText>
                <View
                  style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}
                >
                  {detail ? (
                    <AppText tone="muted" variant="small">
                      {historicalDirectionLabels[text.after.direction]}
                    </AppText>
                  ) : null}
                  <LegAmount mine={mine} part={text.after} />
                </View>
              </View>
            </View>
            <View
              style={{
                backgroundColor: colors.border,
                height: 1,
              }}
            />
            <AppText tone="muted" variant="small">
              {text.explanation}
            </AppText>
          </View>
        )
      })}
    </View>
  )
}

export function ConversionLegsSkeleton({ legs = 2 }: { legs?: number }) {
  return (
    <View style={{ gap: CARD_GAP }}>
      {Array.from({ length: legs }, (_, line) => line).map((line) => (
        <SkeletonBlock
          height={118}
          key={`conversion-leg-skeleton-${String(line)}`}
          radius={radii.card}
        />
      ))}
      <SkeletonText variant="small" width="60%" />
    </View>
  )
}
