import { View } from "react-native"

import { CategoryIcon } from "@/components/category-icon"
import { Money } from "@/components/money"
import { AppText } from "@/components/text"
import type { Expense } from "@/generated/api/model"
import { convertedExpenseLine, ratesSentence } from "@/lib/conversion"
import { addedByLine, expenseSubtitle } from "@/lib/expense-detail"
import { expenseEffect } from "@/lib/expense-effect"

import { DeletedBanner } from "./deleted-banner"

export function ExpenseSummary({
  expense,
  meId,
  onRestore,
  restoring,
  viaAgent,
}: {
  expense: Expense
  meId: string
  onRestore: () => void
  restoring: boolean
  viaAgent: boolean
}) {
  const deleted = expense.deleted_at !== null
  const effect = expenseEffect(expense, meId)
  const effectTone = deleted ? "muted" : effect?.tone

  return (
    <View style={{ gap: 12 }}>
      <View style={{ alignItems: "flex-start", flexDirection: "row", gap: 12 }}>
        <CategoryIcon category={expense.category} size={44} />
        <View style={{ flex: 1, gap: 3, paddingTop: 2 }}>
          <AppText variant="title">
            {expense.description.trim() === ""
              ? "Expense"
              : expense.description}
          </AppText>
          <AppText tone="muted" variant="small">
            {expenseSubtitle(expense)}
          </AppText>
        </View>
      </View>

      <View
        style={{
          alignItems: "flex-end",
          flexDirection: "row",
          flexWrap: "wrap",
          gap: 10,
        }}
      >
        <Money
          amountMinor={expense.total_minor}
          currency={expense.currency}
          tone={deleted ? "muted" : "auto"}
          variant="moneyLarge"
        />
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

      {expense.converted ? (
        <AppText
          accessibilityLabel={ratesSentence(expense.converted.rates_date)}
          tone="muted"
          variant="caption"
        >
          {convertedExpenseLine(expense.converted)}
        </AppText>
      ) : null}

      {deleted ? (
        <DeletedBanner onRestore={onRestore} restoring={restoring} />
      ) : null}

      <AppText tone="muted" variant="caption">
        {addedByLine(expense, meId, viaAgent)}
      </AppText>
    </View>
  )
}
