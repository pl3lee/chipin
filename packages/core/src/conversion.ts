import type { ConvertedBalancesBody } from "@chipin/core/generated/model"

export type ConvertedAmount = {
  amountMinor: number
  currency: string
  ratesDate: string
}

export const toConvertedAmount = (
  converted: ConvertedBalancesBody | null | undefined
): ConvertedAmount | null =>
  converted
    ? {
        amountMinor: converted.amount_minor,
        currency: converted.currency,
        ratesDate: converted.rates_date,
      }
    : null
