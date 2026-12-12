import type { Expense } from "@chipin/core/generated/model"
import { displayName } from "@chipin/core/person"

import { PersonLine, PersonLineSkeleton } from "./person-line"
import { PlainMoney } from "./plain-money"
import { DetailSection, DetailSectionSkeleton } from "./section"

export function PayersSection({
  expense,
  meId,
}: {
  expense: Expense
  meId: string
}) {
  const payers = expense.payers ?? []
  if (payers.length === 0) {
    return null
  }

  return (
    <DetailSection title="Paid by">
      {payers.map((payer) => (
        <PersonLine
          key={payer.person.id}
          label={`${displayName(payer.person, meId)} paid`}
          person={payer.person}
          trailing={
            <PlainMoney
              amountMinor={payer.paid_minor}
              currency={expense.currency}
            />
          }
        />
      ))}
    </DetailSection>
  )
}

export function PayersSectionSkeleton() {
  return (
    <DetailSectionSkeleton>
      <PersonLineSkeleton />
    </DetailSectionSkeleton>
  )
}
