import type { GroupTotalBody } from "@chipin/core/generated/model"

import type { CurrencyAmount } from "./balance"
import { outstandingBalances } from "./balance"

export {
  rangeFilters,
  TOTALS_PRESETS,
  type TotalsFilters,
  type TotalsPreset,
  type TotalsRange,
  totalsRange,
} from "@chipin/core/group-totals"

export const spentByCurrency = (
  totals: readonly GroupTotalBody[] | null | undefined
): CurrencyAmount[] =>
  outstandingBalances(
    (totals ?? []).map((total) => ({
      amount_minor: total.spent_minor,
      currency: total.currency,
    }))
  )
