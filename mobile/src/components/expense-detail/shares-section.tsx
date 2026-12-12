import type { Expense } from "@chipin/core/generated/model"
import { displayName } from "@chipin/core/person"
import { View } from "react-native"
import { AppText } from "@/components/text"
import { shareValueLabel, splitMethodLabel } from "@/lib/expense-detail"

import { PersonLine, PersonLineSkeleton } from "./person-line"
import { PlainMoney } from "./plain-money"
import { DetailSection, DetailSectionSkeleton } from "./section"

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

export function SharesSectionSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <DetailSectionSkeleton>
      {Array.from({ length: rows }, (_, line) => line).map((line) => (
        <PersonLineSkeleton key={`share-skeleton-${line}`} />
      ))}
    </DetailSectionSkeleton>
  )
}
