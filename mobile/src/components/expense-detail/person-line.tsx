import type { ReactNode } from "react"
import { View } from "react-native"

import { Avatar } from "@/components/avatar"
import { AppText } from "@/components/text"
import type { Person } from "@/generated/api/model"

export function PersonLine({
  label,
  person,
  trailing,
}: {
  label: string
  person: Person
  trailing: ReactNode
}) {
  return (
    <View
      collapsable={false}
      style={{ alignItems: "center", flexDirection: "row", gap: 10 }}
      testID="person-line"
    >
      <Avatar
        id={person.id}
        isPlaceholder={person.is_placeholder}
        name={person.name}
        size={28}
      />
      <AppText style={{ flex: 1 }} variant="small">
        {label}
      </AppText>
      {trailing}
    </View>
  )
}
