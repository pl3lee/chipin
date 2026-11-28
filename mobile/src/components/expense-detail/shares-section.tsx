import { View } from "react-native"

import { AppText } from "@/components/text"
import type { Expense } from "@/generated/api/model"
import { shareValueLabel, splitMethodLabel } from "@/lib/expense-detail"
import { displayName } from "@/lib/person"

import { PersonLine } from "./person-line"
import { PlainMoney } from "./plain-money"
import { DetailSection } from "./section"

export function SharesSection({
  expense,
  meId,
}: {
  expense: Expense
  meId: string
}) {
  const shares = expense.shares ?? []
  if (shares.length === 0) {
    return null
  }

  return (
    <DetailSection
      detail={splitMethodLabel(expense.split_method)}
      title="Split"
    >
      {shares.map((share) => {
        const value = shareValueLabel(expense.split_method, share.value)
        return (
          <PersonLine
            key={share.person.id}
            label={displayName(share.person, meId)}
            person={share.person}
            trailing={
              <View
                style={{
                  alignItems: "baseline",
                  flexDirection: "row",
                  gap: 8,
                }}
              >
                {value ? (
                  <AppText tone="muted" variant="caption">
                    {value}
                  </AppText>
                ) : null}
                <PlainMoney
                  amountMinor={share.owed_minor}
                  currency={expense.currency}
                />
              </View>
            }
          />
        )
      })}
    </DetailSection>
  )
}
