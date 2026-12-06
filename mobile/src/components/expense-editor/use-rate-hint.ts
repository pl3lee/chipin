import { useGetV1FxRates, useGetV1Me } from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { formatMoney, normalizeCurrency } from "@/lib/money"
import { convertMinorUnits } from "@/lib/rate-hint"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"

const RATES_STALE_TIME = 12 * 60 * 60 * 1000

export type RateHintSource = {
  amountMinor: number | null
  currency: string
  groupCurrency: string | null
  hasGroup: boolean
  itemized: boolean
}

export type RateHint = {
  amountText: string
  convertedMinor: number
  label: string
  targetCurrency: string
}

export function useRateHint({
  amountMinor,
  currency,
  groupCurrency,
  hasGroup,
  itemized,
}: RateHintSource): RateHint | null {
  const subscribed = useScreenSubscribed()
  const meQuery = useGetV1Me({ query: { subscribed } })
  const me = successData(meQuery.data?.data)
  const base = normalizeCurrency(currency)
  const target = hasGroup
    ? groupCurrency === null
      ? null
      : normalizeCurrency(groupCurrency)
    : normalizeCurrency(me?.default_currency ?? "")
  const enabled =
    !itemized &&
    amountMinor !== null &&
    target !== null &&
    target !== "" &&
    target !== base

  const ratesQuery = useGetV1FxRates(
    { base },
    { query: { enabled, staleTime: RATES_STALE_TIME, subscribed } }
  )
  const rates = successData(ratesQuery.data?.data)?.rates ?? null
  const rate = target === null ? null : (rates?.[target] ?? null)

  if (!enabled || amountMinor === null || target === null || rate === null) {
    return null
  }

  const convertedMinor = convertMinorUnits({
    amountMinor,
    currency: base,
    rate,
    targetCurrency: target,
  })
  if (convertedMinor === null) {
    return null
  }

  const amountText = formatMoney(convertedMinor, target)

  return {
    amountText,
    convertedMinor,
    label: `Use ${amountText} at today's rate`,
    targetCurrency: target,
  }
}
