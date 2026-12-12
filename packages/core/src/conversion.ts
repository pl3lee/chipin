import type { ConvertedBalancesBody } from "./generated/model"

export const conversionPreviewNote =
  "No money moves. Past expenses keep their currency. You can undo this."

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
