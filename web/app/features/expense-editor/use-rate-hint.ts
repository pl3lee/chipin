import { normalizeCurrency } from "@chipin/core/money"
import { rateHintAmount } from "@chipin/core/rate-hint"
import { useGetV1FxRates } from "~/generated/api/client"
import { successData } from "~/lib/api-response"

const RATES_STALE_TIME = 12 * 60 * 60 * 1000

export type RateHintSource = {
  amountMinor: number | null
  currency: string
  targetCurrency: string | null
}

export type RateHint = {
  convertedMinor: number
  targetCurrency: string
}

export function useRateHint({
  amountMinor,
  currency,
  targetCurrency,
}: RateHintSource): RateHint | null {
  const base = normalizeCurrency(currency)
  const target =
    targetCurrency === null ? null : normalizeCurrency(targetCurrency)
  const enabled =
    amountMinor !== null && target !== null && target !== "" && target !== base

  const ratesQuery = useGetV1FxRates(
    { base },
    { query: { enabled, staleTime: RATES_STALE_TIME } }
  )
  const rates = successData(ratesQuery.data?.data)?.rates ?? null
  const rate = target === null ? null : (rates?.[target] ?? null)

  if (!enabled || amountMinor === null || target === null || rate === null) {
    return null
  }

  const convertedMinor = rateHintAmount({
    amountMinor,
    currency: base,
    rate,
    targetCurrency: target,
  })
  if (convertedMinor === null) {
    return null
  }

  return { convertedMinor, targetCurrency: target }
}
