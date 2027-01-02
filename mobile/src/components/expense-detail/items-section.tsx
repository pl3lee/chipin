import type { Expense } from "@chipin/core/generated/model"
import { EXTRAS_SPLIT_NOTE } from "@chipin/core/item-claims"
import { midSentenceName } from "@chipin/core/person"
import { View } from "react-native"
import { Divider } from "@/components/divider"
import { AppText } from "@/components/text"

import { PlainMoney } from "./plain-money"
import { DetailSection } from "./section"

/** The tax, tip and fees row both the plain lines and the claim checklist end on. */
export function ItemsExtrasLine({ expense }: { expense: Expense }) {
  if (expense.extras_minor <= 0) {
    return null
  }

  return (
    <View style={{ gap: 10, paddingTop: 2 }}>
      <Divider />
      <View style={{ gap: 2 }}>
        <View
          collapsable={false}
          style={{ alignItems: "center", flexDirection: "row", gap: 10 }}
          testID="item-line"
        >
          <AppText style={{ flex: 1 }} tone="muted" variant="small">
            {"Tax, tip & fees"}
          </AppText>
          <PlainMoney
            amountMinor={expense.extras_minor}
            currency={expense.currency}
          />
        </View>
        <AppText tone="muted" variant="caption">
          {EXTRAS_SPLIT_NOTE}
        </AppText>
      </View>
    </View>
  )
}

export function ItemsSection({
  expense,
  meId,
}: {
  expense: Expense
  meId: string
}) {
  const items = expense.items ?? []
  const shares = expense.shares ?? []

  if (items.length === 0) {
    return null
  }

  const nameFor = (personId: string): string =>
    midSentenceName(
      shares.find((share) => share.person.id === personId)?.person,
      meId
    )

  return (
    <DetailSection title="Items">
      {items.map((item) => {
        const participants = (item.person_ids ?? []).map(nameFor).join(", ")

        return (
          <View key={item.id} style={{ gap: 2 }}>
            <View
              collapsable={false}
              style={{ alignItems: "center", flexDirection: "row", gap: 10 }}
              testID="item-line"
            >
              <AppText style={{ flex: 1 }} variant="small">
                {item.name}
              </AppText>
              <PlainMoney
                amountMinor={item.amount_minor}
                currency={expense.currency}
              />
            </View>
            {participants === "" ? null : (
              <AppText tone="muted" variant="caption">
                {participants}
              </AppText>
            )}
          </View>
        )
      })}
      <ItemsExtrasLine expense={expense} />
    </DetailSection>
  )
}
