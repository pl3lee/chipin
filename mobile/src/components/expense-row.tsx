import { expenseEffect } from "@chipin/core/expense-effect"
import { deletedExpenseLabel } from "@chipin/core/expense-search"
import type { Expense } from "@chipin/core/generated/model"
import { displayName } from "@chipin/core/person"
import { useRouter } from "expo-router"
import type { ReactNode } from "react"
import type { ViewStyle } from "react-native"
import { Pressable, View } from "react-native"
import { CategoryIcon } from "@/components/category-icon"
import { ApproximateMoney } from "@/components/conversion/converted-amount"
import { Money, type MoneyTone } from "@/components/money"
import { SkeletonBlock, SkeletonText } from "@/components/skeleton"
import { AppText, type TextVariant } from "@/components/text"
import { approximateMoneyLabel, expenseConvertedAmount } from "@/lib/conversion"
import { formatShortDate } from "@/lib/date"
import { claimPillLabel } from "@/lib/expense-detail"
import { useExpenseHighlight } from "@/lib/use-expense-highlight"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

const ROW_FRAME: ViewStyle = {
  alignItems: "center",
  flexDirection: "row",
  gap: 12,
  paddingVertical: 14,
}
const ICON_SIZE = 34
const TEXT_GAP = 3
const META_GAP = 4
const TRAILING_GAP = 2

const amountIn = ({
  amountMinor,
  currency,
  deleted = false,
  tone,
  variant,
}: {
  amountMinor: number
  currency: string
  deleted?: boolean
  tone: MoneyTone
  variant: TextVariant
}): ReactNode => (
  <Money
    amountMinor={amountMinor}
    currency={currency}
    style={deleted ? { textDecorationLine: "line-through" } : undefined}
    tone={tone}
    variant={variant}
  />
)

const payerLine = (
  expense: Expense,
  meId: string,
  tone: MoneyTone,
  variant: TextVariant,
  deleted = false
): ReactNode => {
  const payers = expense.payers ?? []
  const myPaid = payers
    .filter((payer) => payer.person.id === meId)
    .reduce((sum, payer) => sum + payer.paid_minor, 0)

  if (myPaid > 0) {
    return (
      <>
        You paid{" "}
        {amountIn({
          amountMinor: myPaid,
          currency: expense.currency,
          deleted,
          tone,
          variant,
        })}
      </>
    )
  }

  if (payers.length === 0) {
    return "No payer"
  }

  const names = payers
    .map((payer) => displayName(payer.person, meId))
    .join(", ")
  return (
    <>
      {names} paid{" "}
      {amountIn({
        amountMinor: expense.total_minor,
        currency: expense.currency,
        deleted,
        tone,
        variant,
      })}
    </>
  )
}

const paymentLine = (
  expense: Expense,
  meId: string,
  tone: MoneyTone,
  variant: TextVariant,
  deleted = false
): ReactNode => {
  const sender = expense.payers?.[0]?.person
  const receiver = expense.shares?.[0]?.person
  const amount = amountIn({
    amountMinor: expense.total_minor,
    currency: expense.currency,
    deleted,
    tone: deleted ? "muted" : tone,
    variant,
  })

  if (sender?.id === meId && receiver) {
    return (
      <>
        You paid {displayName(receiver, meId)} {amount}
      </>
    )
  }
  if (receiver?.id === meId && sender) {
    return (
      <>
        {displayName(sender, meId)} paid you {amount}
      </>
    )
  }
  if (sender && receiver) {
    return (
      <>
        {displayName(sender, meId)} paid {displayName(receiver, meId)} {amount}
      </>
    )
  }

  return <>Payment of {amount}</>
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
  const highlight = useExpenseHighlight()
  const highlightKind =
    highlight?.expenseId === expense.id ? highlight.kind : null
  const router = useRouter()
  const { colors } = useTheme()
  const deleted = expense.deleted_at !== null
  const conversion = expense.kind === "conversion"
  const ledger = conversion || expense.kind === "payment"
  const effect = ledger ? null : expenseEffect(expense, meId)
  const convertedAmount = deleted ? null : expenseConvertedAmount(expense)
  const title = conversion
    ? expense.description
    : ledger
      ? paymentLine(expense, meId, "ink", "heading", deleted)
      : expense.description.trim() || "Expense"
  const payer = ledger
    ? null
    : payerLine(expense, meId, "muted", "caption", deleted)
  const claimPill = ledger
    ? null
    : (claimPillLabel(expense) ??
      (expense.needs_item_claim_confirmation ? "Confirm items" : null))
  const statusPill = deleted ? deletedExpenseLabel : claimPill
  const group = showGroup && expense.group_name !== "" ? expense.group_name : ""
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
        ...ROW_FRAME,
        opacity: pressed ? 0.6 : 1,
        ...(highlightKind !== null
          ? {
              backgroundColor: colors.accentSoft,
              borderColor: colors.accent,
              borderRadius: radii.control,
              borderWidth: 1,
              marginHorizontal: -8,
              paddingHorizontal: 8,
            }
          : null),
      })}
      testID="expense-row"
    >
      <CategoryIcon category={icon} size={ICON_SIZE} />
      <View style={{ flex: 1, gap: TEXT_GAP }}>
        <View
          style={{
            alignItems: "center",
            flexDirection: "row",
            flexWrap: "wrap",
            gap: 6,
          }}
        >
          <AppText
            numberOfLines={2}
            style={{ flexShrink: 1 }}
            tone="ink"
            variant="heading"
          >
            {title}
          </AppText>
          {highlightKind === "new" ? (
            <View
              style={{
                backgroundColor: colors.accent,
                borderRadius: radii.pill,
                paddingHorizontal: 8,
                paddingVertical: 2,
              }}
              testID="new-pill"
            >
              <AppText tone="inverse" variant="caption">
                New
              </AppText>
            </View>
          ) : null}
          {statusPill ? (
            <View
              style={{
                backgroundColor: deleted ? colors.cardAlt : colors.accentSoft,
                borderRadius: radii.pill,
                paddingHorizontal: 8,
                paddingVertical: 2,
              }}
              testID={deleted ? "deleted-expense-pill" : "claim-pill"}
            >
              <AppText tone={deleted ? "muted" : "accent"} variant="caption">
                {statusPill}
              </AppText>
            </View>
          ) : null}
        </View>
        <View
          style={{
            alignItems: "center",
            flexDirection: "row",
            gap: META_GAP,
          }}
        >
          {payer === null ? null : (
            <>
              <AppText
                numberOfLines={1}
                style={{ flexShrink: 1 }}
                tone="muted"
                variant="caption"
              >
                {payer}
              </AppText>
              <AppText style={{ flexShrink: 0 }} tone="muted" variant="caption">
                ·
              </AppText>
            </>
          )}
          <AppText style={{ flexShrink: 0 }} tone="muted" variant="caption">
            {formatShortDate(expense.date)}
          </AppText>
          {group === "" ? null : (
            <>
              <AppText style={{ flexShrink: 0 }} tone="muted" variant="caption">
                ·
              </AppText>
              <AppText
                numberOfLines={1}
                style={{ flexShrink: 1 }}
                tone="muted"
                variant="caption"
              >
                {group}
              </AppText>
            </>
          )}
        </View>
      </View>
      {effect === null && convertedAmount === null ? null : (
        <View style={{ alignItems: "flex-end", gap: TRAILING_GAP }}>
          {effect === null ? null : effect.tone === "muted" ? (
            <AppText tone="muted" variant="caption">
              {effect.label}
            </AppText>
          ) : deleted ? (
            <Money
              amountMinor={effect.amountMinor}
              currency={expense.currency}
              style={{
                textDecorationColor: colors.muted,
                textDecorationLine: "line-through",
              }}
              tone="muted"
            />
          ) : (
            <>
              <AppText tone="muted" variant="caption">
                {effect.label}
              </AppText>
              <Money
                amountMinor={effect.amountMinor}
                currency={expense.currency}
                tone={effect.tone}
              />
            </>
          )}
          {convertedAmount ? (
            <ApproximateMoney
              amountMinor={Math.abs(convertedAmount.amountMinor)}
              currency={convertedAmount.currency}
              label={approximateMoneyLabel(
                Math.abs(convertedAmount.amountMinor),
                convertedAmount.currency,
                convertedAmount.ratesDate
              )}
            />
          ) : null}
        </View>
      )}
    </Pressable>
  )
}

export function ExpenseRowSkeleton({
  showGroup = false,
}: {
  showGroup?: boolean
}) {
  return (
    <View style={ROW_FRAME}>
      <SkeletonBlock
        height={ICON_SIZE}
        radius={radii.control}
        width={ICON_SIZE}
      />
      <View style={{ flex: 1, gap: TEXT_GAP }}>
        <SkeletonText variant="heading" width="70%" />
        <View
          style={{
            alignItems: "center",
            flexDirection: "row",
            gap: META_GAP,
          }}
        >
          <SkeletonText variant="caption" width="40%" />
          <SkeletonText variant="caption" width={44} />
          {showGroup ? <SkeletonText variant="caption" width="30%" /> : null}
        </View>
      </View>
      <View style={{ alignItems: "flex-end", gap: TRAILING_GAP }}>
        <SkeletonText variant="caption" width={40} />
        <SkeletonText variant="money" width={62} />
      </View>
    </View>
  )
}
