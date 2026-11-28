import { useRouter } from "expo-router"
import { Pressable, View } from "react-native"

import { CategoryIcon } from "@/components/category-icon"
import { Money } from "@/components/money"
import { AppText } from "@/components/text"
import type { Expense } from "@/generated/api/model"
import { formatShortDate } from "@/lib/date"
import { expenseEffect } from "@/lib/expense-effect"
import { formatMoney } from "@/lib/money"
import { displayName } from "@/lib/person"

const payerLine = (expense: Expense, meId: string): string => {
  const payers = expense.payers ?? []
  const myPaid = payers
    .filter((payer) => payer.person.id === meId)
    .reduce((sum, payer) => sum + payer.paid_minor, 0)

  if (myPaid > 0) {
    return `You paid ${formatMoney(myPaid, expense.currency)}`
  }

  if (payers.length === 0) {
    return "No payer"
  }

  const names = payers
    .map((payer) => displayName(payer.person, meId))
    .join(", ")
  return `${names} paid ${formatMoney(expense.total_minor, expense.currency)}`
}

const paymentLine = (expense: Expense, meId: string): string => {
  const sender = expense.payers?.[0]?.person
  const receiver = expense.shares?.[0]?.person
  const amount = formatMoney(expense.total_minor, expense.currency)

  if (sender?.id === meId && receiver) {
    return `You paid ${displayName(receiver, meId)} ${amount}`
  }
  if (receiver?.id === meId && sender) {
    return `${displayName(sender, meId)} paid you ${amount}`
  }
  if (sender && receiver) {
    return `${displayName(sender, meId)} paid ${displayName(receiver, meId)} ${amount}`
  }

  return `Payment of ${amount}`
}

export function ExpenseRow({
  expense,
  meId,
  showGroup = false,
}: {
  expense: Expense
  meId: string
  showGroup?: boolean
}) {
  const router = useRouter()
  const payment = expense.kind === "payment"
  const effect = payment ? null : expenseEffect(expense, meId)
  const title = payment
    ? paymentLine(expense, meId)
    : expense.description.trim() || "Expense"
  const group =
    showGroup && expense.group_name !== "" ? ` · ${expense.group_name}` : ""
  const detail = payment
    ? `${formatShortDate(expense.date)}${group}`
    : `${payerLine(expense, meId)} · ${formatShortDate(expense.date)}${group}`

  return (
    <Pressable
      accessible
      accessibilityHint="Opens the expense"
      accessibilityRole="button"
      onPress={() => router.push(`/expense/${expense.id}`)}
      style={({ pressed }) => ({
        alignItems: "center",
        flexDirection: "row",
        gap: 12,
        opacity: pressed ? 0.6 : 1,
        paddingHorizontal: 14,
        paddingVertical: 14,
      })}
    >
      <CategoryIcon category={payment ? "payment" : expense.category} />
      <View style={{ flex: 1, gap: 3 }}>
        <AppText
          numberOfLines={2}
          style={payment ? { fontFamily: "Geist_500Medium" } : undefined}
          variant={payment ? "small" : "heading"}
        >
          {title}
        </AppText>
        <AppText tone="muted" variant="caption">
          {detail}
        </AppText>
      </View>
      {effect ? (
        effect.tone === "muted" ? (
          <AppText tone="muted" variant="caption">
            {effect.label}
          </AppText>
        ) : (
          <View style={{ alignItems: "flex-end", gap: 2 }}>
            <AppText tone="muted" variant="caption">
              {effect.label}
            </AppText>
            <Money
              amountMinor={Math.abs(expense.my_effect_minor)}
              currency={expense.currency}
              tone={effect.tone}
            />
          </View>
        )
      ) : null}
    </Pressable>
  )
}
