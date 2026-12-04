import { useRouter } from "expo-router"
import { Pressable, View } from "react-native"

import { CategoryIcon } from "@/components/category-icon"
import { Money } from "@/components/money"
import { AppText } from "@/components/text"
import type { Expense } from "@/generated/api/model"
import {
  approximateMoney,
  approximateMoneyLabel,
  expenseConvertedAmount,
} from "@/lib/conversion"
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
  const conversion = expense.kind === "conversion"
  const ledger = conversion || expense.kind === "payment"
  const effect = ledger ? null : expenseEffect(expense, meId)
  const converted = ledger ? undefined : expense.converted
  const convertedAmount = expenseConvertedAmount(expense)
  const title = conversion
    ? expense.description
    : ledger
      ? paymentLine(expense, meId)
      : expense.description.trim() || "Expense"
  const group = showGroup && expense.group_name !== "" ? expense.group_name : ""
  // The payer and the date are separate captions: joined by a dot they had to
  // share one line, and a long payer cut the date in half on a narrow phone.
  // Each takes two lines if it must, so a big-text phone wraps at a word rather
  // than cutting one.
  const details = ledger
    ? [formatShortDate(expense.date)]
    : [payerLine(expense, meId), formatShortDate(expense.date)]
  const icon = conversion ? "conversion" : ledger ? "payment" : expense.category
  const open = () => {
    if (conversion && expense.conversion_id) {
      router.push(`/conversion/${expense.conversion_id}`)
      return
    }
    router.push(`/expense/${expense.id}`)
  }

  return (
    <Pressable
      accessible
      accessibilityHint={
        conversion ? "Opens the conversion" : "Opens the expense"
      }
      accessibilityRole="button"
      onPress={open}
      style={({ pressed }) => ({
        alignItems: "center",
        flexDirection: "row",
        gap: 12,
        opacity: pressed ? 0.6 : 1,
        paddingHorizontal: 14,
        paddingVertical: 14,
      })}
      testID="expense-row"
    >
      <CategoryIcon category={icon} />
      <View style={{ flex: 1, gap: 3 }}>
        <AppText
          numberOfLines={2}
          style={ledger ? { fontFamily: "Geist_500Medium" } : undefined}
          variant={ledger ? "small" : "heading"}
        >
          {title}
        </AppText>
        <View style={{ columnGap: 8, flexDirection: "row", flexWrap: "wrap" }}>
          {details.map((detail) => (
            <AppText
              key={detail}
              numberOfLines={2}
              style={{ flexShrink: 1 }}
              tone="muted"
              variant="caption"
            >
              {detail}
            </AppText>
          ))}
        </View>
        {/* The group name gets its own line where the list is not already one
            group, so a row never breaks at the "·" between them. */}
        {group === "" ? null : (
          <AppText numberOfLines={1} tone="muted" variant="caption">
            {group}
          </AppText>
        )}
      </View>
      {effect === null && convertedAmount === null ? null : (
        <View style={{ alignItems: "flex-end", gap: 2 }}>
          {effect === null ? null : effect.tone === "muted" ? (
            <AppText tone="muted" variant="caption">
              {effect.label}
            </AppText>
          ) : (
            <>
              <AppText tone="muted" variant="caption">
                {effect.label}
              </AppText>
              <Money
                amountMinor={Math.abs(expense.my_effect_minor)}
                currency={expense.currency}
                tone={effect.tone}
              />
            </>
          )}
          {convertedAmount ? (
            <AppText
              accessibilityLabel={approximateMoneyLabel(
                convertedAmount.amountMinor,
                convertedAmount.currency,
                converted?.rates_date ?? ""
              )}
              tone="muted"
              variant="caption"
            >
              {approximateMoney(
                convertedAmount.amountMinor,
                convertedAmount.currency
              )}
            </AppText>
          ) : null}
        </View>
      )}
    </Pressable>
  )
}
