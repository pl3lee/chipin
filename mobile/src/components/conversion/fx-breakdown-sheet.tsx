import {
  type HomeFigures,
  homeConversionBreakdown,
  homeConversionSourceCurrencies,
} from "@chipin/core/home"
import { View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"
import { BottomSheetModal } from "@/components/bottom-sheet-modal"
import { Money } from "@/components/money"
import { SheetHeader } from "@/components/sheet-header"
import { AppText } from "@/components/text"
import { useGetV1FxRates } from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { ratesLabel } from "@/lib/conversion"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"
import { useTheme } from "@/theme/use-theme"

const DECIMAL_PATTERN = /^(\d+)(?:\.(\d+))?$/
const INVERSE_SCALE = 10n ** 12n

const inverseRate = (rate: string): string | null => {
  const match = DECIMAL_PATTERN.exec(rate.trim())
  if (!match) {
    return null
  }
  const whole = match[1] ?? "0"
  const fraction = match[2] ?? ""
  const numerator = BigInt(`${whole}${fraction}`)
  if (numerator <= 0n) {
    return null
  }
  const denominator = 10n ** BigInt(fraction.length)
  const scaled = (denominator * INVERSE_SCALE) / numerator
  const digits = scaled.toString().padStart(13, "0")
  return `${digits.slice(0, -12)}.${digits.slice(-12)}`
}

export function FxBreakdownSheet({
  figures,
  onClose,
  visible,
}: {
  figures: HomeFigures
  onClose: () => void
  visible: boolean
}) {
  const { colors } = useTheme()
  const subscribed = useScreenSubscribed()
  const target = figures.converted?.currency ?? "USD"
  const sources = homeConversionSourceCurrencies(figures)
  const ratesQuery = useGetV1FxRates(
    { base: target },
    { query: { enabled: visible && sources.length > 0, subscribed } }
  )
  const quotes = successData(ratesQuery.data?.data)
  const rates = quotes?.rates
  const ratesLoading = ratesQuery.isLoading
  const breakdown = homeConversionBreakdown(figures, (source, into) => {
    if (source === into) {
      return "1"
    }
    const quote = rates?.[source]
    return quote === undefined ? null : inverseRate(quote)
  })

  if (breakdown === null) {
    return null
  }

  return (
    <BottomSheetModal onClose={onClose} visible={visible}>
      <SafeAreaView
        edges={["bottom", "left", "right"]}
        style={{
          alignSelf: "center",
          backgroundColor: colors.page,
          borderTopLeftRadius: 20,
          borderTopRightRadius: 20,
          maxWidth: 560,
          width: "100%",
        }}
      >
        <SheetHeader
          onClose={onClose}
          title={`Converted to ${breakdown.currency}`}
        />
        <View
          style={{
            gap: 16,
            paddingBottom: 20,
            paddingHorizontal: 20,
            paddingTop: 8,
          }}
        >
          <View style={{ gap: 12 }}>
            {breakdown.rows.map((row) => (
              <View
                key={`${row.currency}-${row.direction}`}
                style={{
                  alignItems: "center",
                  flexDirection: "row",
                  gap: 10,
                  justifyContent: "space-between",
                }}
              >
                <View style={{ flexShrink: 1 }}>
                  <AppText tone="muted" variant="caption">
                    {row.direction === "owed" ? "Owed to you" : "You owe"}
                  </AppText>
                  <Money
                    amountMinor={row.amountMinor}
                    currency={row.currency}
                    variant="small"
                  />
                </View>
                <AppText tone="muted" variant="small">
                  →
                </AppText>
                <View style={{ alignItems: "flex-end", flexShrink: 1 }}>
                  <AppText tone="muted" variant="caption">
                    Estimated in {breakdown.currency}
                  </AppText>
                  {row.convertedAmountMinor === null ? (
                    <AppText tone="muted" variant="small">
                      {ratesLoading ? "Loading…" : "No rate"}
                    </AppText>
                  ) : (
                    <Money
                      amountMinor={row.convertedAmountMinor}
                      currency={breakdown.currency}
                      tone="muted"
                      variant="small"
                    />
                  )}
                </View>
              </View>
            ))}
          </View>
          <AppText tone="muted" variant="small">
            {quotes && quotes.date !== breakdown.ratesDate
              ? `Home estimate · ${ratesLabel(breakdown.ratesDate)}`
              : ratesLabel(breakdown.ratesDate)}
          </AppText>
          {quotes && quotes.date !== breakdown.ratesDate ? (
            <AppText tone="muted" variant="small">
              {`Breakdown · ${ratesLabel(quotes.date)}`}
            </AppText>
          ) : null}
        </View>
      </SafeAreaView>
    </BottomSheetModal>
  )
}
