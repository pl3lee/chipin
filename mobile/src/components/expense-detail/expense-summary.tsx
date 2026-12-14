import { expenseEffect } from "@chipin/core/expense-effect"
import type { Expense } from "@chipin/core/generated/model"
import type { PaymentDetails } from "@chipin/core/payment"
import { View } from "react-native"
import { CategoryIcon } from "@/components/category-icon"
import { Money } from "@/components/money"
import { SkeletonBlock, SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { convertedExpenseLine } from "@/lib/conversion"
import { addedByLine, expenseSubtitle } from "@/lib/expense-detail"
import { radii } from "@/theme/tokens"

import { DeletedBanner } from "./deleted-banner"

const ICON_SIZE = 44
const SUMMARY_GAP = 12
const HEADER_ROW = {
  alignItems: "flex-start",
  flexDirection: "row",
  gap: 12,
} as const
const AMOUNT_ROW = {
  alignItems: "flex-end",
  flexDirection: "row",
  flexWrap: "wrap",
  gap: 10,
} as const

export function ExpenseSummary({
  expense,
  meId,
  onRestore,
  payment,
  restoring,
  viaAgent,
}: {
  expense: Expense
  meId: string
  onRestore: () => void
  payment: PaymentDetails | null
  restoring: boolean
  viaAgent: boolean
}) {
  const deleted = expense.deleted_at !== null
  const effect = payment ? null : expenseEffect(expense, meId)
  const effectTone = deleted ? "muted" : effect?.tone

  return (
    <View style={{ gap: SUMMARY_GAP }}>
      <View style={HEADER_ROW}>
        <CategoryIcon category={expense.category} size={ICON_SIZE} />
        <View style={{ flex: 1, gap: 3, paddingTop: 2 }}>
          <AppText variant="title">
            {payment
              ? payment.title
              : expense.description.trim() === ""
                ? "Expense"
                : expense.description}
          </AppText>
          <AppText tone="muted" variant="small">
            {expenseSubtitle(expense)}
          </AppText>
        </View>
      </View>

      <View style={AMOUNT_ROW}>
        <Money
          amountMinor={expense.total_minor}
          currency={expense.currency}
          tone={deleted ? "muted" : "ink"}
          variant="moneyLarge"
        />
        {payment?.effectLabel ? (
          <View
            style={{
              alignItems: "baseline",
              flexDirection: "row",
              gap: 4,
              paddingBottom: 4,
            }}
          >
            <AppText
              tone={deleted ? "muted" : (payment.effectTone ?? "muted")}
              variant="small"
            >
              {payment.effectLabel}
            </AppText>
            <Money
              amountMinor={expense.total_minor}
              currency={expense.currency}
              tone={deleted ? "muted" : (payment.effectTone ?? "muted")}
            />
          </View>
        ) : null}
        {effect !== null && effect.tone !== "muted" ? (
          <View
            style={{
              alignItems: "baseline",
              flexDirection: "row",
              gap: 4,
              paddingBottom: 4,
            }}
          >
            <AppText
              tone={effectTone === "muted" ? "muted" : effect.tone}
              variant="small"
            >
              {effect.label}
            </AppText>
            <Money
              amountMinor={Math.abs(expense.my_effect_minor)}
              currency={expense.currency}
              tone={effectTone === "muted" ? "muted" : effect.tone}
            />
          </View>
        ) : null}
      </View>

      {!payment && expense.converted ? (
        <AppText tone="muted" variant="caption">
          {convertedExpenseLine(expense.converted)}
        </AppText>
      ) : null}

      {deleted ? (
        <DeletedBanner onRestore={onRestore} restoring={restoring} />
      ) : null}

      <AppText numberOfLines={1} tone="muted" variant="caption">
        {addedByLine(expense, meId, viaAgent)}
      </AppText>
    </View>
  )
}

export function ExpenseSummarySkeleton() {
  return (
    <View style={{ gap: SUMMARY_GAP }}>
      <View style={HEADER_ROW}>
        <SkeletonBlock
          height={ICON_SIZE}
          radius={radii.control}
          width={ICON_SIZE}
        />
        <View style={{ flex: 1, gap: 3, paddingTop: 2 }}>
          <SkeletonText variant="title" width="70%" />
          <SkeletonText variant="small" width="45%" />
        </View>
      </View>

      <View style={AMOUNT_ROW}>
        <SkeletonText variant="moneyLarge" width={140} />
        <SkeletonText variant="small" width={90} />
      </View>

      <SkeletonText variant="caption" width="55%" />
    </View>
  )
}
