import type { PaymentDetails } from "@chipin/core/payment"
import { displayName } from "@chipin/core/person"
import { View } from "react-native"
import { AppText } from "@/components/text"

import { PersonLine } from "./person-line"
import { DetailSection } from "./section"

export function PaymentParties({
  meId,
  payment,
}: {
  meId: string
  payment: PaymentDetails
}) {
  const parties = [
    { label: "From", person: payment.sender },
    { label: "To", person: payment.receiver },
  ]

  return (
    <View style={{ gap: 12 }}>
      {parties.map(({ label, person }) => (
        <DetailSection key={label} title={label}>
          {person ? (
            <PersonLine
              label={displayName(person, meId)}
              person={person}
              trailing={null}
            />
          ) : (
            <AppText tone="muted" variant="small">
              Unknown
            </AppText>
          )}
        </DetailSection>
      ))}
    </View>
  )
}
