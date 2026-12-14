import type { PaymentDetails } from "@chipin/core/payment"
import { displayName } from "@chipin/core/person"
import { Ionicons } from "@expo/vector-icons"
import { Fragment } from "react"
import { View } from "react-native"
import { AppText } from "@/components/text"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

import { PersonLine } from "./person-line"

export function PaymentNote({ note }: { note: string }) {
  const { colors } = useTheme()

  return (
    <View
      style={{
        backgroundColor: colors.card,
        borderColor: colors.border,
        borderRadius: radii.card,
        borderWidth: 1,
        gap: 6,
        padding: 16,
      }}
    >
      <AppText tone="muted" variant="caption">
        Note
      </AppText>
      <AppText variant="small">{note}</AppText>
    </View>
  )
}

export function PaymentParties({
  meId,
  payment,
}: {
  meId: string
  payment: PaymentDetails
}) {
  const { colors } = useTheme()
  const parties = [
    { label: "From", person: payment.sender },
    { label: "To", person: payment.receiver },
  ]

  return (
    <View
      style={{
        backgroundColor: colors.card,
        borderColor: colors.border,
        borderRadius: radii.card,
        borderWidth: 1,
        padding: 16,
      }}
    >
      <View style={{ alignItems: "center", flexDirection: "row", gap: 10 }}>
        {parties.map(({ label, person }, index) => (
          <Fragment key={label}>
            {index > 0 ? (
              <Ionicons color={colors.muted} name="arrow-forward" size={20} />
            ) : null}
            <View style={{ flex: 1, gap: 6 }}>
              <AppText tone="muted" variant="caption">
                {label}
              </AppText>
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
            </View>
          </Fragment>
        ))}
      </View>
    </View>
  )
}
