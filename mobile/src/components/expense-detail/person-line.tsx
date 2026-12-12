import type { Person } from "@chipin/core/generated/model"
import type { ReactNode } from "react"
import type { ViewStyle } from "react-native"
import { View } from "react-native"
import { Avatar } from "@/components/avatar"
import { SkeletonCircle, SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"

const LINE: ViewStyle = { alignItems: "center", flexDirection: "row", gap: 10 }
const AVATAR_SIZE = 28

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
    <View collapsable={false} style={LINE} testID="person-line">
      <Avatar
        id={person.id}
        isPlaceholder={person.is_placeholder}
        name={person.name}
        size={AVATAR_SIZE}
      />
      <AppText style={{ flex: 1 }} variant="small">
        {label}
      </AppText>
      {trailing}
    </View>
  )
}

export function PersonLineSkeleton() {
  return (
    <View style={LINE}>
      <SkeletonCircle size={AVATAR_SIZE} />
      <View style={{ flex: 1 }}>
        <SkeletonText variant="small" width="55%" />
      </View>
      <SkeletonText variant="money" width={56} />
    </View>
  )
}
