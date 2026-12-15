import type { GroupTotalBody } from "@chipin/core/generated/model"

import type { CurrencyAmount } from "./balance"
import { outstandingBalances } from "./balance"

export const spentByCurrency = (
  totals: readonly GroupTotalBody[] | null | undefined
): CurrencyAmount[] =>
  outstandingBalances(
    (totals ?? []).map((total) => ({
      amount_minor: total.spent_minor,
      currency: total.currency,
    }))
  )
